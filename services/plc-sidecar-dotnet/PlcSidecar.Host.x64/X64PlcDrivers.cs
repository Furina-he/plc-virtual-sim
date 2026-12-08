using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using IoTClient.Clients.Modbus;
using IoTClient.Clients.PLC;
using IoTClient.Enums;
using PlcSidecar.Protocol;
using S7.Net;

namespace PlcSidecar.Host.x64;

/// <summary>
/// Routes x64 Sidecar sessions across S7NetPlus (SIEMENS_S7_TCP), PLCSIM Adv / NetToPLCSim
/// (SIEMENS_PLCSIM), IoTClient MC 3E / Modbus TCP (MITSUBISHI_MC_TCP), dynamic-reflection
/// MX Component v5 x64 (MITSUBISHI_GX_SIM2), and deterministic LoopbackMockPlcAdapter.
/// Strictly honors HardwareIsolationGuard and never bundles proprietary Siemens/Mitsubishi DLLs.
/// </summary>
public sealed class X64PlcBridgeRouter : IPlcBridgeDriver, IDisposable
{
    private readonly bool _mockMode;
    private readonly LoopbackMockPlcAdapter _mockAdapter = new();
    private readonly Dictionary<ushort, short> _hmiCache = new();
    private readonly Queue<SidecarConnectionEvent> _pendingStateEvents = new();

    private PlcDriverKind _activeDriver = PlcDriverKind.BuiltinIec;
    private SidecarHandshakeConfig? _activeConfig;
    private Plc? _s7Client;
    private MitsubishiClient? _mcClient;
    private ModbusTcpClient? _modbusClient;
    private object? _mx64ComObject;
    private Type? _mx64ComType;
    private int _cyclesSinceCpuPoll;
    private string? _lastStatusPollError;

    public PlcConnectionState State { get; private set; } = PlcConnectionState.Configured;
    public uint SessionEpoch { get; private set; }

    public SidecarConnectionEvent? DequeuePendingStateEvent()
    {
        return _pendingStateEvents.Count > 0 ? _pendingStateEvents.Dequeue() : null;
    }

    private void TransitionLiveState(
        PlcConnectionState nextState,
        string code,
        string? detail = null,
        string? failureStage = null,
        string? rawError = null)
    {
        if (State == nextState)
        {
            if (string.IsNullOrEmpty(rawError) || string.Equals(_lastStatusPollError, rawError, StringComparison.Ordinal))
            {
                return;
            }
        }
        State = nextState;
        _lastStatusPollError = string.IsNullOrEmpty(rawError) ? null : rawError;
        _pendingStateEvents.Enqueue(new SidecarConnectionEvent(
            SessionEpoch,
            nextState,
            code,
            Detail: detail,
            FailureStage: failureStage,
            RawError: rawError));
    }

    public X64PlcBridgeRouter(bool mockMode)
    {
        _mockMode = mockMode;
    }

    public void ConfigureSession(uint sessionEpoch, bool cpuRunning)
    {
        SessionEpoch = sessionEpoch;
        _mockAdapter.ConfigureSession(sessionEpoch, cpuRunning);
        State = _mockAdapter.State;
    }

    public SidecarConnectionEvent ApplyMockControl(SidecarMockControlCommand command)
    {
        var evt = _mockAdapter.ApplyMockControl(command);
        State = evt.State;
        return evt;
    }

    public SidecarConnectionEvent ApplyHandshake(SidecarHandshakeConfig config)
    {
        CloseLiveClients();
        SessionEpoch = config.SessionEpoch;
        _activeConfig = config;
        _lastStatusPollError = null;

        if (!PlcDriverKindParser.TryParse(config.Driver, out var parsedDriver))
        {
            State = PlcConnectionState.Configured;
            return new SidecarConnectionEvent(
                SessionEpoch,
                State,
                SidecarDiagnosticCodes.ConnectionFailed,
                Detail: $"Unsupported driver '{config.Driver}'");
        }

        _activeDriver = parsedDriver;

        // In mock / automated test mode OR BUILTIN_IEC, route exclusively to deterministic in-memory loopback.
        if (_mockMode || parsedDriver == PlcDriverKind.BuiltinIec)
        {
            var evt = _mockAdapter.ApplyHandshake(config);
            State = evt.State;
            return evt;
        }

        // Extra defense-in-depth hardware isolation gate
        if (HardwareIsolationGuard.IsTestOrMockEnvironment())
        {
            State = PlcConnectionState.DisconnectedFrozen;
            return new SidecarConnectionEvent(
                SessionEpoch,
                State,
                SidecarDiagnosticCodes.LivePlcHardwareForbiddenInTestMode);
        }

        return parsedDriver switch
        {
            PlcDriverKind.SiemensS7Tcp => ConnectSiemensS7Tcp(config),
            PlcDriverKind.SiemensPlcSim => ConnectSiemensPlcSim(config),
            PlcDriverKind.MitsubishiMcTcp => ConnectMitsubishiMcTcp(config),
            PlcDriverKind.MitsubishiGxSim2 => ConnectMitsubishiMx64(config),
            _ => _mockAdapter.ApplyHandshake(config),
        };
    }

    public byte[]? HandleBinaryFrame(ReadOnlySpan<byte> frameBytes)
    {
        if (frameBytes.IsEmpty) return null;

        if (_mockMode || _activeDriver == PlcDriverKind.BuiltinIec)
        {
            return _mockAdapter.HandleBinaryFrame(frameBytes);
        }

        var frameType = (SidecarFrameType)frameBytes[0];
        return frameType switch
        {
            SidecarFrameType.IoCycle => HandleLiveIoCycle(SidecarFrameCodec.DecodeIoCycle(frameBytes)),
            SidecarFrameType.HmiRegDelta => HandleLiveHmiDelta(SidecarFrameCodec.DecodeHmiRegDelta(frameBytes)),
            _ => null,
        };
    }

    public void FreezeOnDisconnect()
    {
        CloseLiveClients();
        _mockAdapter.FreezeOnDisconnect();
        State = PlcConnectionState.DisconnectedFrozen;
    }

    private SidecarConnectionEvent ConnectSiemensS7Tcp(
        SidecarHandshakeConfig config,
        Port102ProbeSummary? port102Probe = null)
    {
        var host = string.IsNullOrWhiteSpace(config.Host) ? "192.168.0.1" : config.Host.Trim();
        var rack = (short)(config.Rack ?? 0);
        var slot = (short)(config.Slot ?? 1);
        var cpuType = slot == 2 ? CpuType.S7300 : CpuType.S71200;
        var sw = Stopwatch.StartNew();

        try
        {
            var plc = new Plc(cpuType, host, rack, slot)
            {
                ReadTimeout = 1500,
                WriteTimeout = 1500,
            };
            plc.Open();
            if (!plc.IsConnected)
            {
                plc.Close();
                sw.Stop();
                State = PlcConnectionState.Configured;
                return new SidecarConnectionEvent(
                    SessionEpoch,
                    State,
                    SidecarDiagnosticCodes.PlcNotReachable,
                    Detail: $"{host}:102 (Rack={rack}, Slot={slot}) 未能建立 S7 连接",
                    FailureStage: SidecarConnectionStages.PlcHandshake,
                    RawError: $"s7_open_not_connected:{host}:102(rack={rack},slot={slot})",
                    HandshakeDurationMs: Math.Round(sw.Elapsed.TotalMilliseconds, 1),
                    Port102Probe: port102Probe);
            }

            _s7Client = plc;
            _cyclesSinceCpuPoll = 0;
            var (cpuRunning, statusByte, statusError) = ProbeSiemensCpuRunning(plc);
            sw.Stop();
            var handshakeMs = Math.Round(sw.Elapsed.TotalMilliseconds, 1);

            State = cpuRunning ? PlcConnectionState.PlcRunSynced : PlcConnectionState.BridgeReady;
            if (statusError is not null)
            {
                _lastStatusPollError = $"s7_read_status_failed: {statusError}";
                return new SidecarConnectionEvent(
                    SessionEpoch,
                    State,
                    SidecarDiagnosticCodes.PlcCpuStopped,
                    Detail: $"S7 握手已通 ({host}, Rack={rack}, Slot={slot})，但读取 CPU 运行状态失败（常见原因：博途未勾选允许 PUT/GET 通信访问）",
                    FailureStage: SidecarConnectionStages.CpuStatusPoll,
                    RawError: $"s7_read_status_failed: {statusError}",
                    HandshakeDurationMs: handshakeMs,
                    Port102Probe: port102Probe);
            }

            var statusLabel = statusByte.HasValue
                ? $"0x{statusByte.Value:X2} {(cpuRunning ? "RUN" : "STOP")}"
                : (cpuRunning ? "RUN" : "STOP");
            return new SidecarConnectionEvent(
                SessionEpoch,
                State,
                cpuRunning ? SidecarDiagnosticCodes.Ok : SidecarDiagnosticCodes.PlcCpuStopped,
                Detail: $"S7 TCP {host} (Rack={rack}, Slot={slot}, CPU={statusLabel})",
                HandshakeDurationMs: handshakeMs,
                Port102Probe: port102Probe);
        }
        catch (Exception ex)
        {
            sw.Stop();
            var errText = SidecarDetailFormatter.FormatException(ex);
            Console.Error.WriteLine($"[x64] s7_connect_error host={host} rack={rack} slot={slot} elapsedMs={sw.Elapsed.TotalMilliseconds:F1}: {errText}");
            State = PlcConnectionState.Configured;
            return new SidecarConnectionEvent(
                SessionEpoch,
                State,
                SidecarDiagnosticCodes.PlcNotReachable,
                Detail: $"{host}:102 ({errText})",
                FailureStage: SidecarConnectionStages.PlcHandshake,
                RawError: errText,
                HandshakeDurationMs: Math.Round(sw.Elapsed.TotalMilliseconds, 1),
                Port102Probe: port102Probe);
        }
    }

    private SidecarConnectionEvent ConnectSiemensPlcSim(SidecarHandshakeConfig config)
    {
        var variant = config.PlcsimVariant?.Trim().ToUpperInvariant() ?? "S7_1200_G1_NETTOPLCSIM";
        if (variant == "S7_1500_ADV")
        {
            // Dynamic reflection probe for host-installed PLCSIM Advanced API (never bundled!)
            var apiAssembly = TryProbePlcSimAdvancedAssembly();
            if (apiAssembly is null)
            {
                State = PlcConnectionState.Configured;
                return new SidecarConnectionEvent(
                    SessionEpoch,
                    State,
                    SidecarDiagnosticCodes.PlcSimAdvMissing,
                    Detail: "Siemens.Simatic.Simulation.Runtime.Api.x64.dll not found on host",
                    FailureStage: SidecarConnectionStages.BridgeCheck,
                    RawError: "plcsim_adv_api_dll_not_found");
            }

            var advHost = string.IsNullOrWhiteSpace(config.Host) ? "127.0.0.1" : config.Host.Trim();
            return ConnectSiemensS7Tcp(config with { Host = advHost, Rack = config.Rack ?? 0, Slot = config.Slot ?? 1 });
        }

        // Standard S7-1200 (G1) · NetToPLCSim bridges over a local NetToPLCSim listening address (typically 127.0.0.1:102)
        var host = string.IsNullOrWhiteSpace(config.Host) ? "127.0.0.1" : config.Host.Trim();
        var port = config.Port ?? 102;
        var isAdmin = Environment.IsPrivilegedProcess;
        var localIps = SidecarEnvProbe.GetLocalIpv4Addresses();
        var probeTarget = SidecarEnvProbe.IsLocalHostAddress(host, localIps) ? host : "127.0.0.1";
        var port102Probe = SidecarEnvProbe.InspectPort102(probeTarget);

        var precheckFailure = SidecarEnvProbe.EvaluateSiemensG1Precheck(
            SessionEpoch,
            host,
            port,
            isAdmin,
            localIps,
            port102Probe);

        if (precheckFailure is not null)
        {
            Console.Error.WriteLine(
                $"[x64] plcsim_g1_precheck_failed host={host} port={port} code={precheckFailure.Code} owner={port102Probe.OwnerKind}:{port102Probe.OwnerProcessName}(pid={port102Probe.OwnerPid}) nettoplcsimRunning={port102Probe.NetToPlcSimRunning} isAdmin={isAdmin}");
            State = PlcConnectionState.Configured;
            return precheckFailure;
        }

        return ConnectSiemensS7Tcp(
            config with { Host = host, Rack = config.Rack ?? 0, Slot = config.Slot ?? 1 },
            port102Probe);
    }

    private SidecarConnectionEvent ConnectMitsubishiMcTcp(SidecarHandshakeConfig config)
    {
        var host = string.IsNullOrWhiteSpace(config.Host) ? "192.168.3.39" : config.Host.Trim();
        var protocol = config.McProtocol?.Trim().ToUpperInvariant() ?? "MC_3E";
        var port = config.Port ?? (protocol == "MODBUS_TCP" ? 502 : 5000);
        var sw = Stopwatch.StartNew();

        try
        {
            if (protocol == "MODBUS_TCP")
            {
                var modbus = new ModbusTcpClient(host, port);
                var openRes = modbus.Open();
                if (!openRes.IsSucceed)
                {
                    modbus.Close();
                    sw.Stop();
                    var rawErr = SidecarDetailFormatter.Sanitize(openRes.Err) is { Length: > 0 } e
                        ? e
                        : $"modbus_open_failed:{host}:{port}";
                    State = PlcConnectionState.Configured;
                    return new SidecarConnectionEvent(
                        SessionEpoch,
                        State,
                        SidecarDiagnosticCodes.PlcNotReachable,
                        Detail: $"Modbus TCP {host}:{port} ({rawErr})",
                        FailureStage: SidecarConnectionStages.PlcHandshake,
                        RawError: rawErr,
                        HandshakeDurationMs: Math.Round(sw.Elapsed.TotalMilliseconds, 1));
                }

                _modbusClient = modbus;
            }
            else
            {
                var mc = new MitsubishiClient(MitsubishiVersion.Qna_3E, host, port);
                var openRes = mc.Open();
                if (!openRes.IsSucceed)
                {
                    mc.Close();
                    sw.Stop();
                    var rawErr = SidecarDetailFormatter.Sanitize(openRes.Err) is { Length: > 0 } e
                        ? e
                        : $"mc3e_open_failed:{host}:{port}";
                    State = PlcConnectionState.Configured;
                    return new SidecarConnectionEvent(
                        SessionEpoch,
                        State,
                        SidecarDiagnosticCodes.PlcNotReachable,
                        Detail: $"MC 3E SLMP {host}:{port} ({rawErr})",
                        FailureStage: SidecarConnectionStages.PlcHandshake,
                        RawError: rawErr,
                        HandshakeDurationMs: Math.Round(sw.Elapsed.TotalMilliseconds, 1));
                }

                _mcClient = mc;
            }

            _cyclesSinceCpuPoll = 0;
            bool cpuRunning;
            if (_mcClient is not null)
            {
                cpuRunning = ProbeMitsubishiMcCpuRunning(_mcClient);
            }
            else if (_modbusClient is not null)
            {
                // Verify live Modbus TCP responsiveness on an explicitly mapped address (read-only)
                // without touching unassigned coils/registers.
                var probeOk = ModbusMappedIoSynchronizer.TryProbeConnection(
                    new IoTModbusTransport(_modbusClient),
                    config.IoMappings,
                    config.HmiBindings);
                if (!probeOk)
                {
                    _modbusClient.Close();
                    _modbusClient = null;
                    sw.Stop();
                    State = PlcConnectionState.Configured;
                    return new SidecarConnectionEvent(
                        SessionEpoch,
                        State,
                        SidecarDiagnosticCodes.PlcNotReachable,
                        Detail: $"Modbus TCP {host}:{port} mapped read probe failed",
                        FailureStage: SidecarConnectionStages.CpuStatusPoll,
                        RawError: $"modbus_mapped_read_probe_failed:{host}:{port}",
                        HandshakeDurationMs: Math.Round(sw.Elapsed.TotalMilliseconds, 1));
                }
                var (mbState, mbCode) = ModbusMappedIoSynchronizer.EvaluateSessionState(
                    config.CpuRunning,
                    probeOk);
                sw.Stop();
                State = mbState;
                return new SidecarConnectionEvent(
                    SessionEpoch,
                    State,
                    mbCode,
                    Detail: $"{protocol} {host}:{port}",
                    HandshakeDurationMs: Math.Round(sw.Elapsed.TotalMilliseconds, 1));
            }
            else
            {
                cpuRunning = false;
            }

            sw.Stop();
            State = cpuRunning ? PlcConnectionState.PlcRunSynced : PlcConnectionState.BridgeReady;
            return new SidecarConnectionEvent(
                SessionEpoch,
                State,
                cpuRunning ? SidecarDiagnosticCodes.Ok : SidecarDiagnosticCodes.PlcCpuStopped,
                Detail: $"{protocol} {host}:{port}",
                HandshakeDurationMs: Math.Round(sw.Elapsed.TotalMilliseconds, 1));
        }
        catch (Exception ex)
        {
            sw.Stop();
            var errText = SidecarDetailFormatter.FormatException(ex);
            Console.Error.WriteLine($"[x64] mc_connect_error protocol={protocol} host={host}:{port}: {errText}");
            State = PlcConnectionState.Configured;
            return new SidecarConnectionEvent(
                SessionEpoch,
                State,
                SidecarDiagnosticCodes.PlcNotReachable,
                Detail: $"{protocol} {host}:{port} ({errText})",
                FailureStage: SidecarConnectionStages.PlcHandshake,
                RawError: errText,
                HandshakeDurationMs: Math.Round(sw.Elapsed.TotalMilliseconds, 1));
        }
    }

    private SidecarConnectionEvent ConnectMitsubishiMx64(SidecarHandshakeConfig config)
    {
        if (!OperatingSystem.IsWindows())
        {
            State = PlcConnectionState.Configured;
            return new SidecarConnectionEvent(
                SessionEpoch,
                State,
                SidecarDiagnosticCodes.MxComponentMissing,
                Detail: "MX Component COM is only supported on Windows hosts");
        }

        // Dynamically probe 64-bit MX Component v5 ProgID without bundling proprietary DLLs
        var comType64 = Type.GetTypeFromProgID("ActUtlType64Lib.ActUtlType64")
            ?? Type.GetTypeFromProgID("ActUtlType64.ActUtlType64");

        if (comType64 is null)
        {
            // Check if 32-bit MX Component v4 ProgID is registered -> signal Electron to switch to plc-bridge-mx86.exe
            var comType32 = Type.GetTypeFromProgID("ActUtlType.ActUtlType");
            State = PlcConnectionState.Configured;
            return new SidecarConnectionEvent(
                SessionEpoch,
                State,
                comType32 is not null
                    ? SidecarDiagnosticCodes.Mx86SidecarRequired
                    : SidecarDiagnosticCodes.MxComponentMissing,
                Detail: comType32 is not null
                    ? "Detected 32-bit MX Component v4; switch to plc-bridge-mx86.exe STA worker"
                    : "Neither MX Component v5 (x64) nor v4 (x86) detected on host");
        }

        var sw = Stopwatch.StartNew();
        try
        {
            var instance = Activator.CreateInstance(comType64);
            if (instance is null)
            {
                sw.Stop();
                State = PlcConnectionState.Configured;
                return new SidecarConnectionEvent(
                    SessionEpoch,
                    State,
                    SidecarDiagnosticCodes.MxComponentMissing,
                    FailureStage: SidecarConnectionStages.BridgeCheck,
                    RawError: "mx64_activator_returned_null",
                    HandshakeDurationMs: Math.Round(sw.Elapsed.TotalMilliseconds, 1));
            }

            var station = config.LogicalStationNumber ?? 1;
            comType64.InvokeMember(
                "ActLogicalStationNumber",
                BindingFlags.SetProperty,
                null,
                instance,
                [station]);

            var openCode = Convert.ToInt32(
                comType64.InvokeMember("Open", BindingFlags.InvokeMethod, null, instance, null) ?? -1);
            if (openCode != 0)
            {
                sw.Stop();
                State = PlcConnectionState.Configured;
                return new SidecarConnectionEvent(
                    SessionEpoch,
                    State,
                    SidecarDiagnosticCodes.ConnectionFailed,
                    Detail: $"MX Component v5 Open() failed with code 0x{openCode:X8} (station {station})",
                    FailureStage: SidecarConnectionStages.PlcHandshake,
                    RawError: $"mx_open_error:0x{openCode:X8}(station={station})",
                    HandshakeDurationMs: Math.Round(sw.Elapsed.TotalMilliseconds, 1));
            }

            _mx64ComObject = instance;
            _mx64ComType = comType64;
            _cyclesSinceCpuPoll = 0;
            var cpuRunning = ProbeMxComCpuRunning(instance, comType64);
            sw.Stop();
            State = cpuRunning ? PlcConnectionState.PlcRunSynced : PlcConnectionState.BridgeReady;
            return new SidecarConnectionEvent(
                SessionEpoch,
                State,
                cpuRunning ? SidecarDiagnosticCodes.Ok : SidecarDiagnosticCodes.PlcCpuStopped,
                Detail: $"MX Component v5 x64 Station #{station}",
                HandshakeDurationMs: Math.Round(sw.Elapsed.TotalMilliseconds, 1));
        }
        catch (Exception ex)
        {
            sw.Stop();
            var errText = SidecarDetailFormatter.FormatException(ex);
            Console.Error.WriteLine($"[x64] mx64_connect_error: {errText}");
            State = PlcConnectionState.Configured;
            return new SidecarConnectionEvent(
                SessionEpoch,
                State,
                SidecarDiagnosticCodes.ConnectionFailed,
                Detail: $"MX v5 COM activation failed ({errText})",
                FailureStage: SidecarConnectionStages.PlcHandshake,
                RawError: errText,
                HandshakeDurationMs: Math.Round(sw.Elapsed.TotalMilliseconds, 1));
        }
    }

    private byte[]? HandleLiveIoCycle(IoCycleFrame incoming)
    {
        if (incoming.SessionEpoch != SessionEpoch) return null;

        var doBits = new byte[SidecarProtocolConstants.BitPayloadBytes];
        var aoValues = new short[SidecarProtocolConstants.AnalogChannelCount];

        // Periodically poll real PLC CPU RUN/STOP status (every cycle while BridgeReady so RUN
        // transition is immediate, and every 5 cycles = 100ms while PlcRunSynced).
        var shouldPollCpu = State == PlcConnectionState.BridgeReady || (++_cyclesSinceCpuPoll >= 5);
        if (shouldPollCpu)
        {
            _cyclesSinceCpuPoll = 0;
            try
            {
                bool? liveRunning = null;
                string? statusPollError = null;
                if (_s7Client is not null && _s7Client.IsConnected)
                {
                    var (isRun, _, s7StatusErr) = ProbeSiemensCpuRunning(_s7Client);
                    liveRunning = isRun;
                    statusPollError = s7StatusErr;
                }
                else if (_mcClient is not null)
                {
                    liveRunning = ProbeMitsubishiMcCpuRunning(_mcClient);
                }
                else if (_modbusClient is not null)
                {
                    var probeOk = ModbusMappedIoSynchronizer.TryProbeConnection(
                        new IoTModbusTransport(_modbusClient),
                        _activeConfig?.IoMappings,
                        _activeConfig?.HmiBindings);
                    if (!probeOk)
                    {
                        TransitionLiveState(
                            PlcConnectionState.DisconnectedFrozen,
                            SidecarDiagnosticCodes.ConnectionFailed,
                            detail: "modbus_mapped_probe_failed",
                            failureStage: SidecarConnectionStages.CpuStatusPoll,
                            rawError: "modbus_mapped_probe_failed");
                        FreezeOnDisconnect();
                        return null;
                    }
                    liveRunning = _activeConfig?.CpuRunning != false;
                }
                else if (_mx64ComObject is not null && _mx64ComType is not null)
                {
                    liveRunning = ProbeMxComCpuRunning(_mx64ComObject, _mx64ComType);
                }

                if (liveRunning.HasValue)
                {
                    if (liveRunning.Value)
                    {
                        TransitionLiveState(PlcConnectionState.PlcRunSynced, SidecarDiagnosticCodes.Ok);
                    }
                    else
                    {
                        TransitionLiveState(
                            PlcConnectionState.BridgeReady,
                            SidecarDiagnosticCodes.PlcCpuStopped,
                            detail: statusPollError is not null
                                ? "读取西门子 CPU 运行状态失败（常见原因：博途未勾选允许 PUT/GET 通信访问）"
                                : null,
                            failureStage: statusPollError is not null ? SidecarConnectionStages.CpuStatusPoll : null,
                            rawError: statusPollError is not null ? $"s7_read_status_failed: {statusPollError}" : null);
                    }
                }
            }
            catch (Exception ex)
            {
                var errText = SidecarDetailFormatter.FormatException(ex);
                Console.Error.WriteLine($"[x64] cpu_poll_error driver={_activeDriver}: {errText}");
                TransitionLiveState(
                    PlcConnectionState.DisconnectedFrozen,
                    SidecarDiagnosticCodes.ConnectionFailed,
                    detail: errText,
                    failureStage: SidecarConnectionStages.CpuStatusPoll,
                    rawError: errText);
                FreezeOnDisconnect();
                return null;
            }
        }

        if (State != PlcConnectionState.PlcRunSynced)
        {
            return SidecarFrameCodec.EncodeIoCycle(new IoCycleFrame(SessionEpoch, incoming.Tick, doBits, aoValues));
        }

        var mappings = _activeConfig?.IoMappings;
        try
        {
            if (_s7Client is not null && _s7Client.IsConnected)
            {
                SyncSiemensIo(_s7Client, incoming, mappings, doBits, aoValues);
            }
            else if (_mcClient is not null)
            {
                SyncMitsubishiMcIo(_mcClient, incoming, mappings, doBits, aoValues);
            }
            else if (_modbusClient is not null)
            {
                ModbusMappedIoSynchronizer.Sync(
                    new IoTModbusTransport(_modbusClient),
                    incoming,
                    mappings,
                    doBits,
                    aoValues);
            }
            else if (_mx64ComObject is not null && _mx64ComType is not null)
            {
                SyncMxComIo(_mx64ComObject, _mx64ComType, incoming, mappings, doBits, aoValues);
            }
            else
            {
                TransitionLiveState(
                    PlcConnectionState.DisconnectedFrozen,
                    SidecarDiagnosticCodes.TransportDisconnected,
                    detail: "s7_or_plc_client_not_connected",
                    failureStage: SidecarConnectionStages.IoCycleSync,
                    rawError: "plc_client_disconnected_before_io_sync");
                FreezeOnDisconnect();
                return null;
            }
        }
        catch (Exception ex)
        {
            var errText = SidecarDetailFormatter.FormatException(ex);
            Console.Error.WriteLine($"[x64] io_cycle_error driver={_activeDriver}: {errText}");
            TransitionLiveState(
                PlcConnectionState.DisconnectedFrozen,
                SidecarDiagnosticCodes.ConnectionFailed,
                detail: errText,
                failureStage: SidecarConnectionStages.IoCycleSync,
                rawError: errText);
            FreezeOnDisconnect();
            return null;
        }

        return SidecarFrameCodec.EncodeIoCycle(new IoCycleFrame(SessionEpoch, incoming.Tick, doBits, aoValues));
    }

    private byte[]? HandleLiveHmiDelta(HmiRegDeltaFrame incoming)
    {
        if (incoming.SessionEpoch != SessionEpoch) return null;

        var outbound = new List<HmiRegDeltaEntry>();
        var bindings = _activeConfig?.HmiBindings;
        var bindingByIdx = bindings?.ToDictionary(b => b.RegIndex, b => b.PlcAddress)
            ?? new Dictionary<ushort, string>();

        try
        {
            foreach (var entry in incoming.Entries)
            {
                _hmiCache[entry.RegIndex] = entry.Value;
                if (bindingByIdx.TryGetValue(entry.RegIndex, out var addr))
                {
                    WriteLiveWordRegister(addr, entry.Value);
                }
            }

            foreach (var (regIndex, addr) in bindingByIdx)
            {
                var liveVal = ReadLiveWordRegister(addr);
                if (liveVal.HasValue && (!_hmiCache.TryGetValue(regIndex, out var prev) || prev != liveVal.Value))
                {
                    _hmiCache[regIndex] = liveVal.Value;
                    outbound.Add(new HmiRegDeltaEntry(regIndex, liveVal.Value));
                }
            }
        }
        catch (Exception ex)
        {
            var errText = SidecarDetailFormatter.FormatException(ex);
            Console.Error.WriteLine($"[x64] hmi_delta_error driver={_activeDriver}: {errText}");
            TransitionLiveState(
                PlcConnectionState.DisconnectedFrozen,
                SidecarDiagnosticCodes.ConnectionFailed,
                detail: errText,
                failureStage: SidecarConnectionStages.HmiSync,
                rawError: errText);
            FreezeOnDisconnect();
            return null;
        }

        return SidecarFrameCodec.EncodeHmiRegDelta(new HmiRegDeltaFrame(SessionEpoch, outbound));
    }

    private static void SyncSiemensIo(
        Plc plc,
        IoCycleFrame incoming,
        IReadOnlyList<SidecarIoMappingRule>? mappings,
        byte[] doBits,
        short[] aoValues)
    {
        // Strictly obey configured I/O mappings; never touch unmapped PLC bytes/coils.
        if (mappings is null || mappings.Count == 0)
        {
            return;
        }

        foreach (var rule in mappings)
        {
            if (!SidecarPlcAddressParser.TryParse(PlcAddressBrand.Siemens, rule.PlcAddress, out var parsed) || parsed is null)
            {
                continue;
            }

            var kind = rule.Kind.ToUpperInvariant();
            if (kind == "DI" && parsed.IsBit &&
                SidecarPlcAddressParser.TryResolveRuleBitSlot(rule, parsed, out var diSlot))
            {
                var bitVal = SidecarPlcAddressParser.GetBit(incoming.BitPayload, diSlot);
                var dataType = parsed.Area switch
                {
                    "I" => DataType.Input,
                    "M" => DataType.Memory,
                    "DBX" => DataType.DataBlock,
                    _ => DataType.Input,
                };
                plc.WriteBit(dataType, parsed.DbNumber, parsed.ByteOrIndex, parsed.BitIndex, bitVal);
            }
            else if (kind == "DO" && parsed.IsBit &&
                SidecarPlcAddressParser.TryResolveRuleBitSlot(rule, parsed, out var doSlot))
            {
                var dataType = parsed.Area switch
                {
                    "Q" => DataType.Output,
                    "M" => DataType.Memory,
                    "DBX" => DataType.DataBlock,
                    _ => DataType.Output,
                };
                var raw = plc.Read(dataType, parsed.DbNumber, parsed.ByteOrIndex, VarType.Bit, 1, (byte)parsed.BitIndex);
                if (raw is bool bVal)
                {
                    SidecarPlcAddressParser.SetBit(doBits, doSlot, bVal);
                }
            }
            else if (kind == "AI" && !parsed.IsBit &&
                SidecarPlcAddressParser.TryResolveRuleAnalogSlot(rule, parsed, out var aiSlot))
            {
                var val = incoming.AnalogPayload[aiSlot];
                var dataType = parsed.Area == "IW" ? DataType.Input : parsed.Area == "MW" ? DataType.Memory : DataType.DataBlock;
                plc.Write(dataType, parsed.DbNumber, parsed.ByteOrIndex, val);
            }
            else if (kind == "AO" && !parsed.IsBit &&
                SidecarPlcAddressParser.TryResolveRuleAnalogSlot(rule, parsed, out var aoSlot))
            {
                var dataType = parsed.Area == "QW" ? DataType.Output : parsed.Area == "MW" ? DataType.Memory : DataType.DataBlock;
                var raw = plc.Read(dataType, parsed.DbNumber, parsed.ByteOrIndex, VarType.Int, 1);
                if (raw is short sVal)
                {
                    aoValues[aoSlot] = sVal;
                }
            }
        }
    }

    private static void SyncMitsubishiMcIo(
        MitsubishiClient mc,
        IoCycleFrame incoming,
        IReadOnlyList<SidecarIoMappingRule>? mappings,
        byte[] doBits,
        short[] aoValues)
    {
        if (mappings is null || mappings.Count == 0) return;

        foreach (var rule in mappings)
        {
            if (!SidecarPlcAddressParser.TryParse(PlcAddressBrand.Mitsubishi, rule.PlcAddress, out var parsed) || parsed is null)
            {
                continue;
            }

            var kind = rule.Kind.ToUpperInvariant();
            if (kind == "DI" && parsed.IsBit &&
                SidecarPlcAddressParser.TryResolveRuleBitSlot(rule, parsed, out var diSlot))
            {
                var val = SidecarPlcAddressParser.GetBit(incoming.BitPayload, diSlot);
                mc.Write(parsed.Canonical, val);
            }
            else if (kind == "DO" && parsed.IsBit &&
                SidecarPlcAddressParser.TryResolveRuleBitSlot(rule, parsed, out var doSlot))
            {
                var read = mc.ReadBoolean(parsed.Canonical);
                if (read.IsSucceed)
                {
                    SidecarPlcAddressParser.SetBit(doBits, doSlot, read.Value);
                }
            }
            else if (kind == "AI" && !parsed.IsBit &&
                SidecarPlcAddressParser.TryResolveRuleAnalogSlot(rule, parsed, out var aiSlot))
            {
                mc.Write(parsed.Canonical, incoming.AnalogPayload[aiSlot]);
            }
            else if (kind == "AO" && !parsed.IsBit &&
                SidecarPlcAddressParser.TryResolveRuleAnalogSlot(rule, parsed, out var aoSlot))
            {
                var read = mc.ReadInt16(parsed.Canonical);
                if (read.IsSucceed)
                {
                    aoValues[aoSlot] = read.Value;
                }
            }
        }
    }

    private sealed class IoTModbusTransport(ModbusTcpClient client) : IModbusIoTransport
    {
        public void WriteCoil(int address, bool value) => client.Write(address.ToString(), value);

        public bool TryReadCoil(int address, out bool value)
        {
            var res = client.ReadCoil(address.ToString());
            value = res.IsSucceed && res.Value;
            return res.IsSucceed;
        }

        public void WriteHoldingRegister(int address, short value) => client.Write(address.ToString(), value);

        public bool TryReadHoldingRegister(int address, out short value)
        {
            var res = client.ReadInt16(address.ToString());
            value = res.IsSucceed ? res.Value : (short)0;
            return res.IsSucceed;
        }
    }

    private static (bool IsRunning, byte? StatusByte, string? ErrorText) ProbeSiemensCpuRunning(Plc plc)
    {
        try
        {
            // S7 SZL 0x0424 status byte: 0x08 == RUN, 0x04 == STOP, 0x05 == STARTUP
            var status = plc.ReadStatus();
            return (status == 0x08, status, null);
        }
        catch (Exception ex)
        {
            var errText = SidecarDetailFormatter.FormatException(ex);
            Console.Error.WriteLine($"[x64] s7_read_status_failed (check PUT/GET permission): {errText}");
            // Never assume RUN when status cannot be positively confirmed
            return (false, null, errText);
        }
    }

    private static bool ProbeMitsubishiMcCpuRunning(MitsubishiClient mc)
    {
        try
        {
            // FX5U / iQ-F / iQ-R RUN monitor special relay SM400
            var sm400 = mc.ReadBoolean("SM400");
            if (sm400.IsSucceed && sm400.Value) return true;
        }
        catch { /* fallback to FX3U M8000 */ }

        try
        {
            // FX3U / MELSEC-F RUN monitor special relay M8000
            var m8000 = mc.ReadBoolean("M8000");
            if (m8000.IsSucceed && m8000.Value) return true;
        }
        catch { /* stay safe in BridgeReady */ }

        return false;
    }

    private static bool ProbeMxComCpuRunning(object comObj, Type comType)
    {
        foreach (var dev in new[] { "SM400", "M8000" })
        {
            try
            {
                var args = new object[] { dev, 0 };
                var modifiers = new ParameterModifier(2);
                modifiers[1] = true;
                var rc = Convert.ToInt32(
                    comType.InvokeMember("GetDevice", BindingFlags.InvokeMethod, null, comObj, args, [modifiers], null, null) ?? -1);
                if (rc == 0 && Convert.ToInt32(args[1]) != 0)
                {
                    return true;
                }
            }
            catch { /* try fallback device */ }
        }
        return false;
    }

    private static void SyncMxComIo(
        object comObj,
        Type comType,
        IoCycleFrame incoming,
        IReadOnlyList<SidecarIoMappingRule>? mappings,
        byte[] doBits,
        short[] aoValues)
    {
        if (mappings is null || mappings.Count == 0) return;

        foreach (var rule in mappings)
        {
            if (!SidecarPlcAddressParser.TryParse(PlcAddressBrand.Mitsubishi, rule.PlcAddress, out var parsed) || parsed is null)
            {
                continue;
            }

            var kind = rule.Kind.ToUpperInvariant();
            if (kind == "DI" && parsed.IsBit &&
                SidecarPlcAddressParser.TryResolveRuleBitSlot(rule, parsed, out var diSlot))
            {
                var val = SidecarPlcAddressParser.GetBit(incoming.BitPayload, diSlot) ? 1 : 0;
                comType.InvokeMember("SetDevice", BindingFlags.InvokeMethod, null, comObj, [parsed.Canonical, val]);
            }
            else if (kind == "DO" && parsed.IsBit &&
                SidecarPlcAddressParser.TryResolveRuleBitSlot(rule, parsed, out var doSlot))
            {
                var args = new object[] { parsed.Canonical, 0 };
                var modifiers = new ParameterModifier(2);
                modifiers[1] = true;
                comType.InvokeMember("GetDevice", BindingFlags.InvokeMethod, null, comObj, args, [modifiers], null, null);
                var readVal = Convert.ToInt32(args[1]);
                SidecarPlcAddressParser.SetBit(doBits, doSlot, readVal != 0);
            }
            else if (kind == "AI" && !parsed.IsBit &&
                SidecarPlcAddressParser.TryResolveRuleAnalogSlot(rule, parsed, out var aiSlot))
            {
                comType.InvokeMember(
                    "SetDevice",
                    BindingFlags.InvokeMethod,
                    null,
                    comObj,
                    [parsed.Canonical, (int)incoming.AnalogPayload[aiSlot]]);
            }
            else if (kind == "AO" && !parsed.IsBit &&
                SidecarPlcAddressParser.TryResolveRuleAnalogSlot(rule, parsed, out var aoSlot))
            {
                var args = new object[] { parsed.Canonical, 0 };
                var modifiers = new ParameterModifier(2);
                modifiers[1] = true;
                comType.InvokeMember("GetDevice", BindingFlags.InvokeMethod, null, comObj, args, [modifiers], null, null);
                aoValues[aoSlot] = checked((short)Math.Clamp(Convert.ToInt32(args[1]), short.MinValue, short.MaxValue));
            }
        }
    }

    private void WriteLiveWordRegister(string plcAddress, short value)
    {
        if (_s7Client is not null && _s7Client.IsConnected &&
            SidecarPlcAddressParser.TryParse(PlcAddressBrand.Siemens, plcAddress, out var s7) && s7 is not null)
        {
            var dataType = s7.Area == "DBW" ? DataType.DataBlock : s7.Area == "MW" ? DataType.Memory : DataType.Output;
            _s7Client.Write(dataType, s7.DbNumber, s7.ByteOrIndex, value);
            return;
        }

        if (_mcClient is not null &&
            SidecarPlcAddressParser.TryParse(PlcAddressBrand.Mitsubishi, plcAddress, out var mc) && mc is not null)
        {
            _mcClient.Write(mc.Canonical, value);
            return;
        }

        if (_modbusClient is not null &&
            SidecarPlcAddressParser.TryParse(PlcAddressBrand.Mitsubishi, plcAddress, out var mb) &&
            mb is not null &&
            SidecarPlcAddressParser.TryResolveModbusAddress(mb, out var isCoil, out var modbusOffset))
        {
            if (isCoil)
            {
                if (mb.Area != "Y") _modbusClient.Write(modbusOffset.ToString(), value != 0);
            }
            else
            {
                _modbusClient.Write(modbusOffset.ToString(), value);
            }
            return;
        }

        if (_mx64ComObject is not null && _mx64ComType is not null &&
            SidecarPlcAddressParser.TryParse(PlcAddressBrand.Mitsubishi, plcAddress, out var mx) && mx is not null)
        {
            _mx64ComType.InvokeMember("SetDevice", BindingFlags.InvokeMethod, null, _mx64ComObject, [mx.Canonical, (int)value]);
        }
    }

    private short? ReadLiveWordRegister(string plcAddress)
    {
        if (_s7Client is not null && _s7Client.IsConnected &&
            SidecarPlcAddressParser.TryParse(PlcAddressBrand.Siemens, plcAddress, out var s7) && s7 is not null)
        {
            var dataType = s7.Area == "DBW" ? DataType.DataBlock : s7.Area == "MW" ? DataType.Memory : DataType.Input;
            var raw = _s7Client.Read(dataType, s7.DbNumber, s7.ByteOrIndex, VarType.Int, 1);
            return raw is short sVal ? sVal : null;
        }

        if (_mcClient is not null &&
            SidecarPlcAddressParser.TryParse(PlcAddressBrand.Mitsubishi, plcAddress, out var mc) && mc is not null)
        {
            var res = _mcClient.ReadInt16(mc.Canonical);
            return res.IsSucceed ? res.Value : null;
        }

        if (_modbusClient is not null &&
            SidecarPlcAddressParser.TryParse(PlcAddressBrand.Mitsubishi, plcAddress, out var mb) &&
            mb is not null &&
            SidecarPlcAddressParser.TryResolveModbusAddress(mb, out var isCoil, out var modbusOffset))
        {
            if (isCoil)
            {
                var c = _modbusClient.ReadCoil(modbusOffset.ToString());
                return c.IsSucceed ? (short)(c.Value ? 1 : 0) : null;
            }
            var r = _modbusClient.ReadInt16(modbusOffset.ToString());
            return r.IsSucceed ? r.Value : null;
        }

        if (_mx64ComObject is not null && _mx64ComType is not null &&
            SidecarPlcAddressParser.TryParse(PlcAddressBrand.Mitsubishi, plcAddress, out var mx) && mx is not null)
        {
            var args = new object[] { mx.Canonical, 0 };
            var modifiers = new ParameterModifier(2);
            modifiers[1] = true;
            _mx64ComType.InvokeMember("GetDevice", BindingFlags.InvokeMethod, null, _mx64ComObject, args, [modifiers], null, null);
            return checked((short)Math.Clamp(Convert.ToInt32(args[1]), short.MinValue, short.MaxValue));
        }

        return null;
    }

    private static Assembly? TryProbePlcSimAdvancedAssembly()
    {
        var path = SidecarEnvProbe.FindPlcSimAdvancedApiPath();
        if (path is null) return null;
        try
        {
            return Assembly.LoadFrom(path);
        }
        catch
        {
            return null;
        }
    }

    private void CloseLiveClients()
    {
        try { _s7Client?.Close(); } catch { /* ignore */ }
        _s7Client = null;

        try { _mcClient?.Close(); } catch { /* ignore */ }
        _mcClient = null;

        try { _modbusClient?.Close(); } catch { /* ignore */ }
        _modbusClient = null;

        if (_mx64ComObject is not null && _mx64ComType is not null)
        {
            try
            {
                _mx64ComType.InvokeMember("Close", BindingFlags.InvokeMethod, null, _mx64ComObject, null);
            }
            catch { /* ignore */ }
        }
        _mx64ComObject = null;
        _mx64ComType = null;
    }

    public void Dispose()
    {
        CloseLiveClients();
    }
}
