using System.Buffers.Binary;
using System.Diagnostics;
using System.Net.Sockets;
using System.Reflection;
using IoTClient.Clients.PLC;
using IoTClient.Enums;
using PlcSidecar.Protocol;
using S7.Net;
using S7.Net.Types;

namespace PlcSidecar.Host.x64;

/// <summary>
/// Routes x64 Sidecar sessions across:
/// - Siemens S7 TCP (S7-1200 / S7-1500 / S7-200 SMART / S7-300 / S7-400 via S7NetPlus)
/// - Siemens PLCSIM (S7-1200 G1 NetToPLCSim & S7-1500 / 1200 G2 PLCSIM Advanced)
/// - Mitsubishi MC 3E SLMP (FX5U / FX3U-ENET / Q / iQ-R via IoTClient)
/// - Mitsubishi MX Component v5 x64 (dynamic reflection COM)
/// - Generic Modbus TCP (first-class fallback for Inovance / Xinje / Delta / Schneider / CODESYS / any Modbus PLC)
/// - Deterministic LoopbackMockPlcAdapter in mock/test mode.
///
/// Key P0/P1 real-hardware optimizations:
/// - Coalesced block reads (`ReadBytes` on S7, `FC01/02/03/04` batch on Modbus) + write-on-change DI/AI caching
/// - Bounded TCP pre-connect timeout (3.5s) preventing 21s Windows SYN stalls
/// - Strict error-code propagation on MC 3E, MX COM, and Modbus TCP so cable unplugs freeze safely instead of mimicking CPU STOP
/// - Strictly honors HardwareIsolationGuard and never bundles proprietary Siemens/Mitsubishi DLLs.
/// </summary>
public sealed class X64PlcBridgeRouter : IPlcBridgeDriver, IDisposable
{
    private readonly bool _mockMode;
    private readonly LoopbackMockPlcAdapter _mockAdapter = new();
    private readonly Dictionary<ushort, short> _hmiCache = new();
    private readonly WriteOnChangeCache _writeCache = new(fullRefreshIntervalCycles: 25);
    private readonly Queue<SidecarConnectionEvent> _pendingStateEvents = new();
    private readonly object _clientCloseLock = new();

    private PlcDriverKind _activeDriver = PlcDriverKind.BuiltinIec;
    private SidecarHandshakeConfig? _activeConfig;
    private Plc? _s7Client;
    private MitsubishiClient? _mcClient;
    private ModbusTcpFrameClient? _modbusClient;
    private PlcAddressBrand _modbusBrand = PlcAddressBrand.Modbus;
    private bool _modbusZeroBased = true;
    private object? _mx64ComObject;
    private Type? _mx64ComType;
    private string? _cachedMitsubishiRunDevice;
    private int _cyclesSinceCpuPoll;
    private string? _lastStatusPollError;
    private bool _s7DisableMultiWrite;
    private bool _firstLiveCycleLogged;
    private long _lastSlowCycleLogTimestamp;
    private long _liveSessionEpoch;
    private long _abortedEpoch = -1;

    public PlcConnectionState State { get; private set; } = PlcConnectionState.Configured;
    public uint SessionEpoch { get; private set; }

    public void RequestAbortEpoch(uint sessionEpoch)
    {
        while (true)
        {
            var current = Volatile.Read(ref _abortedEpoch);
            if (current >= sessionEpoch) break;
            if (Interlocked.CompareExchange(ref _abortedEpoch, sessionEpoch, current) == current) break;
        }
        _mockAdapter.RequestAbortEpoch(sessionEpoch);

        // Immediately close active TCP PLC sockets so an in-flight blocked Read/Write unblocks
        // instead of completing a late DI/AI write after the client has already frozen.
        lock (_clientCloseLock)
        {
            if (sessionEpoch >= Volatile.Read(ref _liveSessionEpoch))
            {
                try { _s7Client?.Close(); } catch { /* ignore */ }
                try { _mcClient?.Close(); } catch { /* ignore */ }
                try { _modbusClient?.Close(); } catch { /* ignore */ }
            }
        }
    }

    public bool IsEpochAborted(uint sessionEpoch) => Volatile.Read(ref _abortedEpoch) >= sessionEpoch;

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
        Volatile.Write(ref _liveSessionEpoch, sessionEpoch);
        Volatile.Write(ref _abortedEpoch, -1);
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
        return ApplyHandshake(config, CancellationToken.None);
    }

    public SidecarConnectionEvent ApplyHandshake(SidecarHandshakeConfig config, CancellationToken cancellationToken)
    {
        CloseLiveClients();
        SessionEpoch = config.SessionEpoch;
        Volatile.Write(ref _liveSessionEpoch, config.SessionEpoch);
        Volatile.Write(ref _abortedEpoch, -1);
        _activeConfig = config;
        _lastStatusPollError = null;
        _s7DisableMultiWrite = false;
        _firstLiveCycleLogged = false;
        _lastSlowCycleLogTimestamp = 0;
        _hmiCache.Clear();
        _writeCache.Clear();
        _cachedMitsubishiRunDevice = null;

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

        // Validate every I/O mapping rule (syntax, direction, 1-based bounds, write collisions)
        // before touching either loopback or live PLC hardware.
        if (!SidecarPlcAddressParser.ValidateHandshakeMappings(
            parsedDriver,
            config.ModbusZeroBased ?? true,
            config.IoMappings,
            out var mappingError))
        {
            State = PlcConnectionState.Configured;
            return new SidecarConnectionEvent(
                SessionEpoch,
                State,
                SidecarDiagnosticCodes.InvalidIoMapping,
                Detail: mappingError ?? "I/O 映射表包含非法或方向不兼容地址",
                FailureStage: SidecarConnectionStages.PlcHandshake,
                RawError: mappingError ?? "invalid_io_mapping");
        }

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

        // Enforce offline LAN-only network boundary (PRODUCT.md §3) on all live TCP PLC connections
        if (parsedDriver is PlcDriverKind.SiemensS7Tcp or PlcDriverKind.SiemensPlcSim
            or PlcDriverKind.MitsubishiMcTcp or PlcDriverKind.GenericModbusTcp)
        {
            var targetHost = string.IsNullOrWhiteSpace(config.Host) ? "127.0.0.1" : config.Host.Trim();
            if (!PlcProbeTargetParser.IsAllowedLanHost(targetHost))
            {
                State = PlcConnectionState.Configured;
                return new SidecarConnectionEvent(
                    SessionEpoch,
                    State,
                    SidecarDiagnosticCodes.ConnectionFailed,
                    Detail: $"出于纯离线机房安全边界，禁止连接公网地址 \"{targetHost}\"，仅允许本机环回或局域网私有地址。",
                    FailureStage: SidecarConnectionStages.PlcHandshake,
                    RawError: $"non_lan_host_rejected:{targetHost}");
            }
        }

        return parsedDriver switch
        {
            PlcDriverKind.SiemensS7Tcp => ConnectSiemensS7Tcp(config, cancellationToken: cancellationToken),
            PlcDriverKind.SiemensPlcSim => ConnectSiemensPlcSim(config, cancellationToken),
            PlcDriverKind.MitsubishiMcTcp => ConnectMitsubishiMcTcp(config, cancellationToken),
            PlcDriverKind.MitsubishiGxSim2 => ConnectMitsubishiMx64(config),
            PlcDriverKind.GenericModbusTcp => ConnectGenericModbusTcp(config, cancellationToken),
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

    internal static CpuType ResolveSiemensCpuType(string? cpuModel, short slot)
    {
        return cpuModel?.Trim().ToUpperInvariant() switch
        {
            "S7_1200" => CpuType.S71200,
            "S7_1500" => CpuType.S71500,
            "S7_200_SMART" => CpuType.S7200Smart,
            "S7_300" => CpuType.S7300,
            "S7_400" => CpuType.S7400,
            _ => slot == 2 ? CpuType.S7300 : CpuType.S71200,
        };
    }

    private static string? TryEnsureTcpReachable(string host, int port, int timeoutMs, CancellationToken ct)
    {
        try
        {
            using var tcp = new TcpClient();
            using var linkedCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
            linkedCts.CancelAfter(Math.Max(300, timeoutMs));
            tcp.ConnectAsync(host, port, linkedCts.Token).AsTask().GetAwaiter().GetResult();
            return null;
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            return "connection_cancelled";
        }
        catch (OperationCanceledException)
        {
            return $"tcp_connect_timeout({timeoutMs}ms):{host}:{port}";
        }
        catch (Exception ex)
        {
            return SidecarDetailFormatter.FormatException(ex);
        }
    }

    private SidecarConnectionEvent ConnectSiemensS7Tcp(
        SidecarHandshakeConfig config,
        Port102ProbeSummary? port102Probe = null,
        CancellationToken cancellationToken = default)
    {
        var host = string.IsNullOrWhiteSpace(config.Host) ? "192.168.0.1" : config.Host.Trim();
        var port = config.Port ?? 102;
        var rack = (short)(config.Rack ?? 0);
        var slot = (short)(config.Slot ?? 1);
        var cpuType = ResolveSiemensCpuType(config.SiemensCpuModel, slot);
        var sw = Stopwatch.StartNew();

        // Fast bounded TCP connect check so unreachable LAN IPs fail in <=3.5s instead of 21s
        var tcpErr = TryEnsureTcpReachable(host, port, timeoutMs: 3500, cancellationToken);
        if (tcpErr is not null)
        {
            sw.Stop();
            State = PlcConnectionState.Configured;
            var code = tcpErr == "connection_cancelled"
                ? SidecarDiagnosticCodes.ConnectionCancelled
                : SidecarDiagnosticCodes.PlcNotReachable;
            return new SidecarConnectionEvent(
                SessionEpoch,
                State,
                code,
                Detail: tcpErr == "connection_cancelled" ? "已取消连接" : $"{host}:{port} ({tcpErr})",
                FailureStage: SidecarConnectionStages.PlcHandshake,
                RawError: tcpErr,
                HandshakeDurationMs: Math.Round(sw.Elapsed.TotalMilliseconds, 1),
                Port102Probe: port102Probe);
        }

        try
        {
            var plc = port == 102
                ? new Plc(cpuType, host, rack, slot)
                : new Plc(cpuType, host, port, rack, slot);
            plc.ReadTimeout = 1500;
            plc.WriteTimeout = 1500;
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
                    Detail: $"{host}:{port} ({cpuType}, Rack={rack}, Slot={slot}) 未能建立 S7 连接",
                    FailureStage: SidecarConnectionStages.PlcHandshake,
                    RawError: $"s7_open_not_connected:{host}:{port}(cpu={cpuType},rack={rack},slot={slot})",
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
                    Detail: $"S7 握手已通 ({cpuType} · {host}, Rack={rack}, Slot={slot})，但读取 CPU 运行状态失败（常见原因：博途未勾选允许 PUT/GET 通信访问）",
                    FailureStage: SidecarConnectionStages.CpuStatusPoll,
                    RawError: $"s7_read_status_failed: {statusError}",
                    HandshakeDurationMs: handshakeMs,
                    Port102Probe: port102Probe);
            }

            var statusLabel = statusByte.HasValue
                ? $"0x{statusByte.Value:X2} {(cpuRunning ? "RUN" : "STOP")}"
                : (cpuRunning ? "RUN" : "STOP");
            Console.Error.WriteLine(
                $"[x64] s7_handshake_ok cpu={cpuType} host={host}:{port} rack={rack} slot={slot} status={statusLabel} elapsedMs={handshakeMs:F1} mappings={config.IoMappings?.Count ?? 0} cycleMs={config.CycleIntervalMs}");
            return new SidecarConnectionEvent(
                SessionEpoch,
                State,
                cpuRunning ? SidecarDiagnosticCodes.Ok : SidecarDiagnosticCodes.PlcCpuStopped,
                Detail: $"S7 TCP {cpuType} · {host}:{port} (Rack={rack}, Slot={slot}, CPU={statusLabel})",
                HandshakeDurationMs: handshakeMs,
                Port102Probe: port102Probe);
        }
        catch (Exception ex)
        {
            sw.Stop();
            var errText = SidecarDetailFormatter.FormatException(ex);
            Console.Error.WriteLine($"[x64] s7_connect_error cpu={cpuType} host={host}:{port} rack={rack} slot={slot} elapsedMs={sw.Elapsed.TotalMilliseconds:F1}: {errText}");
            State = PlcConnectionState.Configured;
            return new SidecarConnectionEvent(
                SessionEpoch,
                State,
                SidecarDiagnosticCodes.PlcNotReachable,
                Detail: $"{cpuType} · {host}:{port} ({errText})",
                FailureStage: SidecarConnectionStages.PlcHandshake,
                RawError: errText,
                HandshakeDurationMs: Math.Round(sw.Elapsed.TotalMilliseconds, 1),
                Port102Probe: port102Probe);
        }
    }

    private SidecarConnectionEvent ConnectSiemensPlcSim(
        SidecarHandshakeConfig config,
        CancellationToken cancellationToken)
    {
        var variant = config.PlcsimVariant?.Trim().ToUpperInvariant() ?? "S7_1200_G1_NETTOPLCSIM";
        if (variant == "S7_1500_ADV")
        {
            var advHost = string.IsNullOrWhiteSpace(config.Host) ? "127.0.0.1" : config.Host.Trim();
            var apiPath = SidecarEnvProbe.FindPlcSimAdvancedApiPath();
            var isLoopback = string.Equals(advHost, "127.0.0.1", StringComparison.Ordinal) ||
                             string.Equals(advHost, "localhost", StringComparison.OrdinalIgnoreCase);

            // If user provided a Virtual Eth Adapter IP (non-loopback, e.g. 192.168.0.1), allow direct
            // S7 TCP handshake even when PLCSIM Adv is installed in a custom directory or older API version.
            var advConfig = config with
            {
                Host = advHost,
                Rack = config.Rack ?? 0,
                Slot = config.Slot ?? 1,
                SiemensCpuModel = config.SiemensCpuModel ?? "S7_1500",
            };

            if (!isLoopback)
            {
                var tcpEvt = ConnectSiemensS7Tcp(advConfig, cancellationToken: cancellationToken);
                if (tcpEvt.State is PlcConnectionState.BridgeReady or PlcConnectionState.PlcRunSynced)
                {
                    return tcpEvt;
                }
                if (apiPath is null)
                {
                    return tcpEvt with
                    {
                        Detail = $"{tcpEvt.Detail}（提示：PLCSIM Advanced 需启用 PLCSIM Virtual Eth. Adapter 虚拟网卡模式并填写虚拟 PLC IP；未在标准目录检出官方 API DLL）",
                    };
                }
                return tcpEvt;
            }

            if (apiPath is null)
            {
                State = PlcConnectionState.Configured;
                return new SidecarConnectionEvent(
                    SessionEpoch,
                    State,
                    SidecarDiagnosticCodes.PlcSimAdvMissing,
                    Detail: "未在标准目录检出 PLCSIM Advanced API，且当前目标为 127.0.0.1；若已开启虚拟网卡模式请改填虚拟 PLC IP，经典 S7-1200 (G1) 请切回 NetToPLCSim 通道",
                    FailureStage: SidecarConnectionStages.BridgeCheck,
                    RawError: "plcsim_adv_api_dll_not_found");
            }

            return ConnectSiemensS7Tcp(advConfig, cancellationToken: cancellationToken);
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
            port102Probe,
            cancellationToken);
    }

    private SidecarConnectionEvent ConnectGenericModbusTcp(
        SidecarHandshakeConfig config,
        CancellationToken cancellationToken)
    {
        var host = string.IsNullOrWhiteSpace(config.Host) ? "192.168.1.10" : config.Host.Trim();
        var port = config.Port ?? 502;
        var unitId = (byte)Math.Clamp(config.ModbusUnitId ?? 1, 1, 247);
        var zeroBased = config.ModbusZeroBased ?? true;
        var sw = Stopwatch.StartNew();

        try
        {
            var client = new ModbusTcpFrameClient(host, port, unitId, ioTimeoutMs: 1500);
            client.Connect(connectTimeoutMs: 3500, cancellationToken);

            var probeOk = ModbusMappedIoSynchronizer.TryProbeConnection(
                client,
                PlcAddressBrand.Modbus,
                zeroBased,
                config.IoMappings,
                config.HmiBindings);

            if (!probeOk)
            {
                client.Close();
                sw.Stop();
                State = PlcConnectionState.Configured;
                return new SidecarConnectionEvent(
                    SessionEpoch,
                    State,
                    SidecarDiagnosticCodes.PlcNotReachable,
                    Detail: $"通用 Modbus TCP {host}:{port} (Unit #{unitId}) 建链成功但只读地址探测失败，请检查站号、映射地址范围与 0/1 起步设置",
                    FailureStage: SidecarConnectionStages.CpuStatusPoll,
                    RawError: $"generic_modbus_probe_failed:{host}:{port}(unit={unitId})",
                    HandshakeDurationMs: Math.Round(sw.Elapsed.TotalMilliseconds, 1));
            }

            _modbusClient = client;
            _modbusBrand = PlcAddressBrand.Modbus;
            _modbusZeroBased = zeroBased;
            _cyclesSinceCpuPoll = 0;

            var runCoilAddr = config.ModbusRunCoilAddress?.Trim();
            if (!string.IsNullOrEmpty(runCoilAddr))
            {
                var (commOk, isRun) = ModbusMappedIoSynchronizer.TryReadRunStatus(client, runCoilAddr, zeroBased);
                sw.Stop();
                if (!commOk)
                {
                    client.Close();
                    _modbusClient = null;
                    State = PlcConnectionState.Configured;
                    return new SidecarConnectionEvent(
                        SessionEpoch,
                        State,
                        SidecarDiagnosticCodes.ConnectionFailed,
                        Detail: $"通用 Modbus TCP 无法读取自定义运行状态位 {runCoilAddr}",
                        FailureStage: SidecarConnectionStages.CpuStatusPoll,
                        RawError: $"modbus_run_coil_read_failed:{runCoilAddr}",
                        HandshakeDurationMs: Math.Round(sw.Elapsed.TotalMilliseconds, 1));
                }

                State = isRun ? PlcConnectionState.PlcRunSynced : PlcConnectionState.BridgeReady;
                return new SidecarConnectionEvent(
                    SessionEpoch,
                    State,
                    isRun ? SidecarDiagnosticCodes.Ok : SidecarDiagnosticCodes.PlcCpuStopped,
                    Detail: $"通用 Modbus TCP {host}:{port} (Unit #{unitId}, RUN={runCoilAddr}:{(isRun ? "ON" : "OFF")})",
                    HandshakeDurationMs: Math.Round(sw.Elapsed.TotalMilliseconds, 1));
            }

            var (mbState, mbCode) = ModbusMappedIoSynchronizer.EvaluateSessionState(config.CpuRunning, probeOk);
            sw.Stop();
            State = mbState;
            return new SidecarConnectionEvent(
                SessionEpoch,
                State,
                mbCode,
                Detail: $"通用 Modbus TCP 在线同步 {host}:{port} (Unit #{unitId}, {(zeroBased ? "0-based" : "1-based")})",
                HandshakeDurationMs: Math.Round(sw.Elapsed.TotalMilliseconds, 1));
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            sw.Stop();
            State = PlcConnectionState.Configured;
            return new SidecarConnectionEvent(
                SessionEpoch,
                State,
                SidecarDiagnosticCodes.ConnectionCancelled,
                Detail: "已取消通用 Modbus TCP 连接",
                FailureStage: SidecarConnectionStages.PlcHandshake,
                RawError: "connection_cancelled",
                HandshakeDurationMs: Math.Round(sw.Elapsed.TotalMilliseconds, 1));
        }
        catch (Exception ex)
        {
            sw.Stop();
            var errText = SidecarDetailFormatter.FormatException(ex);
            Console.Error.WriteLine($"[x64] generic_modbus_connect_error host={host}:{port} unit={unitId}: {errText}");
            State = PlcConnectionState.Configured;
            return new SidecarConnectionEvent(
                SessionEpoch,
                State,
                SidecarDiagnosticCodes.PlcNotReachable,
                Detail: $"通用 Modbus TCP {host}:{port} ({errText})",
                FailureStage: SidecarConnectionStages.PlcHandshake,
                RawError: errText,
                HandshakeDurationMs: Math.Round(sw.Elapsed.TotalMilliseconds, 1));
        }
    }

    private SidecarConnectionEvent ConnectMitsubishiMcTcp(
        SidecarHandshakeConfig config,
        CancellationToken cancellationToken)
    {
        var host = string.IsNullOrWhiteSpace(config.Host) ? "192.168.3.39" : config.Host.Trim();
        var protocol = config.McProtocol?.Trim().ToUpperInvariant() ?? "MC_3E";
        var port = config.Port ?? (protocol == "MODBUS_TCP" ? 502 : 5000);
        var sw = Stopwatch.StartNew();

        if (protocol == "MODBUS_TCP")
        {
            var unitId = (byte)Math.Clamp(config.ModbusUnitId ?? 1, 1, 247);
            try
            {
                var client = new ModbusTcpFrameClient(host, port, unitId, ioTimeoutMs: 1500);
                client.Connect(connectTimeoutMs: 3500, cancellationToken);
                var probeOk = ModbusMappedIoSynchronizer.TryProbeConnection(
                    client,
                    PlcAddressBrand.Mitsubishi,
                    zeroBased: true,
                    config.IoMappings,
                    config.HmiBindings);
                if (!probeOk)
                {
                    client.Close();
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
                _modbusClient = client;
                _modbusBrand = PlcAddressBrand.Mitsubishi;
                _modbusZeroBased = true;
                _cyclesSinceCpuPoll = 0;

                var (mbState, mbCode) = ModbusMappedIoSynchronizer.EvaluateSessionState(config.CpuRunning, probeOk);
                sw.Stop();
                State = mbState;
                return new SidecarConnectionEvent(
                    SessionEpoch,
                    State,
                    mbCode,
                    Detail: $"MODBUS_TCP {host}:{port}",
                    HandshakeDurationMs: Math.Round(sw.Elapsed.TotalMilliseconds, 1));
            }
            catch (Exception ex)
            {
                sw.Stop();
                var errText = SidecarDetailFormatter.FormatException(ex);
                Console.Error.WriteLine($"[x64] mc_modbus_connect_error host={host}:{port}: {errText}");
                State = PlcConnectionState.Configured;
                return new SidecarConnectionEvent(
                    SessionEpoch,
                    State,
                    SidecarDiagnosticCodes.PlcNotReachable,
                    Detail: $"MODBUS_TCP {host}:{port} ({errText})",
                    FailureStage: SidecarConnectionStages.PlcHandshake,
                    RawError: errText,
                    HandshakeDurationMs: Math.Round(sw.Elapsed.TotalMilliseconds, 1));
            }
        }

        // Fast TCP pre-check for MC 3E SLMP
        var tcpErr = TryEnsureTcpReachable(host, port, timeoutMs: 3500, cancellationToken);
        if (tcpErr is not null)
        {
            sw.Stop();
            State = PlcConnectionState.Configured;
            var code = tcpErr == "connection_cancelled"
                ? SidecarDiagnosticCodes.ConnectionCancelled
                : SidecarDiagnosticCodes.PlcNotReachable;
            return new SidecarConnectionEvent(
                SessionEpoch,
                State,
                code,
                Detail: tcpErr == "connection_cancelled" ? "已取消连接" : $"MC 3E SLMP {host}:{port} ({tcpErr})",
                FailureStage: SidecarConnectionStages.PlcHandshake,
                RawError: tcpErr,
                HandshakeDurationMs: Math.Round(sw.Elapsed.TotalMilliseconds, 1));
        }

        try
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
            _cyclesSinceCpuPoll = 0;

            var (cpuRunning, commOk, pollErr) = ProbeMitsubishiMcCpuRunning(mc);
            sw.Stop();
            if (!commOk)
            {
                mc.Close();
                _mcClient = null;
                State = PlcConnectionState.Configured;
                return new SidecarConnectionEvent(
                    SessionEpoch,
                    State,
                    SidecarDiagnosticCodes.PlcNotReachable,
                    Detail: $"MC 3E SLMP {host}:{port} 无法读取 SM400/M8000 运行标志（{pollErr ?? "mc3e_status_failed"}），请确认 PLC 已启用 SLMP Binary (3E 帧)",
                    FailureStage: SidecarConnectionStages.CpuStatusPoll,
                    RawError: pollErr ?? "mc3e_status_probe_failed",
                    HandshakeDurationMs: Math.Round(sw.Elapsed.TotalMilliseconds, 1));
            }

            State = cpuRunning ? PlcConnectionState.PlcRunSynced : PlcConnectionState.BridgeReady;
            return new SidecarConnectionEvent(
                SessionEpoch,
                State,
                cpuRunning ? SidecarDiagnosticCodes.Ok : SidecarDiagnosticCodes.PlcCpuStopped,
                Detail: $"MC 3E {host}:{port} ({_cachedMitsubishiRunDevice ?? "SM400/M8000"}={(cpuRunning ? "RUN" : "STOP")})",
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

            var (cpuRunning, commOk, pollErr) = ProbeMxComCpuRunning(instance, comType64);
            sw.Stop();
            if (!commOk)
            {
                CloseLiveClients();
                State = PlcConnectionState.Configured;
                return new SidecarConnectionEvent(
                    SessionEpoch,
                    State,
                    SidecarDiagnosticCodes.ConnectionFailed,
                    Detail: $"MX Component v5 站号 #{station} 打开后无法读取 SM400/M8000（{pollErr ?? "mx_status_failed"}）",
                    FailureStage: SidecarConnectionStages.CpuStatusPoll,
                    RawError: pollErr ?? "mx64_cpu_probe_failed",
                    HandshakeDurationMs: Math.Round(sw.Elapsed.TotalMilliseconds, 1));
            }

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
        if (incoming.SessionEpoch != SessionEpoch ||
            IsEpochAborted(incoming.SessionEpoch) ||
            State == PlcConnectionState.DisconnectedFrozen)
        {
            return null;
        }

        var cycleSw = Stopwatch.StartNew();
        var doBits = new byte[SidecarProtocolConstants.BitPayloadBytes];
        var aoValues = new short[SidecarProtocolConstants.AnalogChannelCount];

        // Periodically poll real PLC CPU RUN/STOP status (every cycle while BridgeReady so RUN
        // transition is immediate, and every 5 cycles while PlcRunSynced).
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
                    var (isRun, commOk, mcErr) = ProbeMitsubishiMcCpuRunning(_mcClient);
                    if (!commOk)
                    {
                        var reason = mcErr ?? "mc3e_cpu_poll_failed";
                        TransitionLiveState(
                            PlcConnectionState.DisconnectedFrozen,
                            SidecarDiagnosticCodes.ConnectionFailed,
                            detail: reason,
                            failureStage: SidecarConnectionStages.CpuStatusPoll,
                            rawError: reason);
                        FreezeOnDisconnect();
                        return null;
                    }
                    liveRunning = isRun;
                }
                else if (_modbusClient is not null)
                {
                    var runCoilAddr = _activeConfig?.ModbusRunCoilAddress?.Trim();
                    if (_modbusBrand == PlcAddressBrand.Modbus && !string.IsNullOrEmpty(runCoilAddr))
                    {
                        var (commOk, isRun) = ModbusMappedIoSynchronizer.TryReadRunStatus(
                            _modbusClient,
                            runCoilAddr,
                            _modbusZeroBased);
                        if (!commOk)
                        {
                            TransitionLiveState(
                                PlcConnectionState.DisconnectedFrozen,
                                SidecarDiagnosticCodes.ConnectionFailed,
                                detail: $"modbus_run_coil_poll_failed:{runCoilAddr}",
                                failureStage: SidecarConnectionStages.CpuStatusPoll,
                                rawError: $"modbus_run_coil_poll_failed:{runCoilAddr}");
                            FreezeOnDisconnect();
                            return null;
                        }
                        liveRunning = isRun;
                    }
                    else
                    {
                        var probeOk = ModbusMappedIoSynchronizer.TryProbeConnection(
                            _modbusClient,
                            _modbusBrand,
                            _modbusZeroBased,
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
                }
                else if (_mx64ComObject is not null && _mx64ComType is not null)
                {
                    var (isRun, commOk, mxErr) = ProbeMxComCpuRunning(_mx64ComObject, _mx64ComType);
                    if (!commOk)
                    {
                        var reason = mxErr ?? "mx64_cpu_poll_failed";
                        TransitionLiveState(
                            PlcConnectionState.DisconnectedFrozen,
                            SidecarDiagnosticCodes.ConnectionFailed,
                            detail: reason,
                            failureStage: SidecarConnectionStages.CpuStatusPoll,
                            rawError: reason);
                        FreezeOnDisconnect();
                        return null;
                    }
                    liveRunning = isRun;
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
        var writeCount = 0;
        var readSpanCount = 0;
        var allowForceRefresh = !shouldPollCpu;
        var epoch = incoming.SessionEpoch;
        try
        {
            if (IsEpochAborted(epoch))
            {
                return null;
            }
            if (_s7Client is not null && _s7Client.IsConnected)
            {
                (writeCount, readSpanCount) = SyncSiemensIo(
                    _s7Client,
                    incoming,
                    mappings,
                    doBits,
                    aoValues,
                    _writeCache,
                    allowForceRefresh);
            }
            else if (_mcClient is not null)
            {
                (writeCount, readSpanCount) = SyncMitsubishiMcIo(
                    _mcClient,
                    incoming,
                    mappings,
                    doBits,
                    aoValues,
                    _writeCache,
                    allowForceRefresh,
                    () => IsEpochAborted(epoch));
            }
            else if (_modbusClient is not null)
            {
                (writeCount, readSpanCount) = ModbusMappedIoSynchronizer.SyncCoalesced(
                    _modbusClient,
                    _modbusBrand,
                    _modbusZeroBased,
                    incoming,
                    mappings,
                    doBits,
                    aoValues,
                    _writeCache,
                    allowForceRefresh,
                    () => IsEpochAborted(epoch));
            }
            else if (_mx64ComObject is not null && _mx64ComType is not null)
            {
                (writeCount, readSpanCount) = SyncMxComIo(
                    _mx64ComObject,
                    _mx64ComType,
                    incoming,
                    mappings,
                    doBits,
                    aoValues,
                    _writeCache,
                    allowForceRefresh,
                    () => IsEpochAborted(epoch));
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
            if (IsEpochAborted(epoch))
            {
                FreezeOnDisconnect();
                return null;
            }
            var errText = BatchIoPlanner.FormatS7WriteException(ex);
            Console.Error.WriteLine($"[x64] io_cycle_error driver={_activeDriver} elapsedMs={cycleSw.Elapsed.TotalMilliseconds:F1}: {errText}");
            TransitionLiveState(
                PlcConnectionState.DisconnectedFrozen,
                SidecarDiagnosticCodes.ConnectionFailed,
                detail: errText,
                failureStage: SidecarConnectionStages.IoCycleSync,
                rawError: errText);
            FreezeOnDisconnect();
            return null;
        }

        if (IsEpochAborted(epoch))
        {
            return null;
        }

        cycleSw.Stop();
        var cycleElapsedMs = cycleSw.Elapsed.TotalMilliseconds;
        var configuredCycleMs = Math.Max(10, _activeConfig?.CycleIntervalMs ?? 20);
        if (!_firstLiveCycleLogged)
        {
            _firstLiveCycleLogged = true;
            Console.Error.WriteLine(
                $"[x64] first_io_cycle_ok driver={_activeDriver} state={State} elapsedMs={cycleElapsedMs:F1} writes={writeCount} readSpans={readSpanCount} cycleMs={configuredCycleMs}");
        }
        else if (cycleElapsedMs >= Math.Max(120, configuredCycleMs * 3))
        {
            var nowTs = Stopwatch.GetTimestamp();
            if (_lastSlowCycleLogTimestamp == 0 ||
                Stopwatch.GetElapsedTime(_lastSlowCycleLogTimestamp, nowTs).TotalSeconds >= 5.0)
            {
                _lastSlowCycleLogTimestamp = nowTs;
                Console.Error.WriteLine(
                    $"[x64] slow_io_cycle driver={_activeDriver} elapsedMs={cycleElapsedMs:F1} writes={writeCount} readSpans={readSpanCount} cycleMs={configuredCycleMs}");
            }
        }

        return SidecarFrameCodec.EncodeIoCycle(new IoCycleFrame(SessionEpoch, incoming.Tick, doBits, aoValues));
    }

    private byte[]? HandleLiveHmiDelta(HmiRegDeltaFrame incoming)
    {
        if (incoming.SessionEpoch != SessionEpoch ||
            IsEpochAborted(incoming.SessionEpoch) ||
            State == PlcConnectionState.DisconnectedFrozen)
        {
            return null;
        }

        var outbound = new List<HmiRegDeltaEntry>();
        var bindings = _activeConfig?.HmiBindings;
        if (bindings is null || bindings.Count == 0)
        {
            return SidecarFrameCodec.EncodeHmiRegDelta(new HmiRegDeltaFrame(SessionEpoch, outbound));
        }

        var bindingByIdx = new Dictionary<ushort, string>(bindings.Count);
        foreach (var b in bindings)
        {
            bindingByIdx[b.RegIndex] = b.PlcAddress;
        }

        try
        {
            foreach (var entry in incoming.Entries)
            {
                if (IsEpochAborted(incoming.SessionEpoch)) return null;
                _hmiCache[entry.RegIndex] = entry.Value;
                if (bindingByIdx.TryGetValue(entry.RegIndex, out var addr))
                {
                    WriteLiveHmiRegister(addr, entry.Value);
                }
            }

            foreach (var (regIndex, addr) in bindingByIdx)
            {
                if (IsEpochAborted(incoming.SessionEpoch)) return null;
                var liveVal = ReadLiveHmiRegister(addr);
                if (liveVal.HasValue && (!_hmiCache.TryGetValue(regIndex, out var prev) || prev != liveVal.Value))
                {
                    _hmiCache[regIndex] = liveVal.Value;
                    outbound.Add(new HmiRegDeltaEntry(regIndex, liveVal.Value));
                }
            }
        }
        catch (Exception ex)
        {
            if (IsEpochAborted(incoming.SessionEpoch))
            {
                FreezeOnDisconnect();
                return null;
            }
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

    private static DataType ResolveSiemensDataType(string area, bool defaultOutput = false) => area switch
    {
        "I" or "IW" => DataType.Input,
        "Q" or "QW" => DataType.Output,
        "M" or "MW" => DataType.Memory,
        "DBX" or "DBW" => DataType.DataBlock,
        _ => defaultOutput ? DataType.Output : DataType.Input,
    };

    private readonly record struct PendingSiemensWrite(
        ParsedPlcAddress Parsed,
        DataType DataType,
        bool IsBit,
        bool BitValue,
        short WordValue);

    private static void WriteSingleSiemensItem(Plc plc, PendingSiemensWrite item)
    {
        if (item.IsBit)
        {
            plc.WriteBit(item.DataType, item.Parsed.DbNumber, item.Parsed.ByteOrIndex, item.Parsed.BitIndex, item.BitValue);
        }
        else
        {
            plc.Write(item.DataType, item.Parsed.DbNumber, item.Parsed.ByteOrIndex, item.WordValue);
        }
    }

    private void FlushSiemensWrites(Plc plc, uint sessionEpoch, IReadOnlyList<PendingSiemensWrite> pendingWrites)
    {
        if (pendingWrites.Count == 0 || IsEpochAborted(sessionEpoch)) return;

        var chunks = BatchIoPlanner.ChunkItems(pendingWrites, BatchIoPlanner.DefaultMaxS7WriteItemsPerPdu);
        foreach (var chunk in chunks)
        {
            if (IsEpochAborted(sessionEpoch)) return;

            if (!_s7DisableMultiWrite && chunk.Count > 1)
            {
                var dataItems = new DataItem[chunk.Count];
                for (var i = 0; i < chunk.Count; i++)
                {
                    var w = chunk[i];
                    dataItems[i] = new DataItem
                    {
                        DataType = w.DataType,
                        VarType = w.IsBit ? VarType.Bit : VarType.Int,
                        DB = w.Parsed.DbNumber,
                        StartByteAdr = w.Parsed.ByteOrIndex,
                        BitAdr = w.IsBit ? (byte)w.Parsed.BitIndex : (byte)0,
                        Count = 1,
                        Value = w.IsBit ? w.BitValue : w.WordValue,
                    };
                }

                try
                {
                    plc.Write(dataItems);
                    continue;
                }
                catch (Exception ex) when (plc.IsConnected && BatchIoPlanner.IsPreExecutionS7MultiWriteRejection(ex))
                {
                    // Safe fallback ONLY on pre-execution PDU/protocol rejection (zero items applied).
                    // Post-response item errors (`AggregateException`) NEVER re-write already-succeeded items.
                    _s7DisableMultiWrite = true;
                    Console.Error.WriteLine(
                        $"[x64] s7_multi_write_fallback count={chunk.Count}: {SidecarDetailFormatter.FormatException(ex)}");
                }
            }

            foreach (var w in chunk)
            {
                if (IsEpochAborted(sessionEpoch)) return;
                WriteSingleSiemensItem(plc, w);
            }
        }
    }

    private (int WriteCount, int ReadSpanCount) SyncSiemensIo(
        Plc plc,
        IoCycleFrame incoming,
        IReadOnlyList<SidecarIoMappingRule>? mappings,
        byte[] doBits,
        short[] aoValues,
        WriteOnChangeCache writeCache,
        bool allowForceRefresh)
    {
        if (mappings is null || mappings.Count == 0)
        {
            return (0, 0);
        }

        var forceRefresh = writeCache.BeginCycleForceRefresh(allowForceRefresh);
        var pendingWrites = new List<PendingSiemensWrite>();
        var doReadRules = new List<(ParsedPlcAddress Parsed, int Slot)>();
        var aoReadRules = new List<(ParsedPlcAddress Parsed, int Slot)>();

        // 1. Collect changed DI / AI writes (batched into <= 8 items per S7 PDU with safe fallback)
        foreach (var rule in mappings)
        {
            if (!SidecarPlcAddressParser.TryParse(PlcAddressBrand.Siemens, rule.PlcAddress, out var parsed) || parsed is null)
            {
                continue;
            }

            var kind = rule.Kind.ToUpperInvariant();
            if (!SidecarPlcAddressParser.IsDirectionCompatible(PlcAddressBrand.Siemens, kind, parsed))
            {
                continue;
            }

            if (kind == "DI" && parsed.IsBit &&
                SidecarPlcAddressParser.TryResolveRuleBitSlot(rule, parsed, out var diSlot))
            {
                var bitVal = SidecarPlcAddressParser.GetBit(incoming.BitPayload, diSlot);
                if (writeCache.ShouldWriteBit(parsed.Canonical, bitVal, forceRefresh))
                {
                    pendingWrites.Add(new PendingSiemensWrite(
                        parsed,
                        ResolveSiemensDataType(parsed.Area),
                        IsBit: true,
                        BitValue: bitVal,
                        WordValue: 0));
                }
            }
            else if (kind == "DO" && parsed.IsBit &&
                SidecarPlcAddressParser.TryResolveRuleBitSlot(rule, parsed, out var doSlot))
            {
                doReadRules.Add((parsed, doSlot));
            }
            else if (kind == "AI" && !parsed.IsBit &&
                SidecarPlcAddressParser.TryResolveRuleAnalogSlot(rule, parsed, out var aiSlot))
            {
                var val = incoming.AnalogPayload[aiSlot];
                if (writeCache.ShouldWriteWord(parsed.Canonical, val, forceRefresh))
                {
                    pendingWrites.Add(new PendingSiemensWrite(
                        parsed,
                        ResolveSiemensDataType(parsed.Area),
                        IsBit: false,
                        BitValue: false,
                        WordValue: val));
                }
            }
            else if (kind == "AO" && !parsed.IsBit &&
                SidecarPlcAddressParser.TryResolveRuleAnalogSlot(rule, parsed, out var aoSlot))
            {
                aoReadRules.Add((parsed, aoSlot));
            }
        }

        FlushSiemensWrites(plc, incoming.SessionEpoch, pendingWrites);
        if (IsEpochAborted(incoming.SessionEpoch)) return (pendingWrites.Count, 0);

        // 2. Coalesced block ReadBytes for all DO bits & AO words (reduces 14-29 calls to 1-2 calls!)
        var readDescriptors = new List<(string Area, int DbNumber, int ByteOffset, int WidthBytes)>(
            doReadRules.Count + aoReadRules.Count);
        foreach (var (p, _) in doReadRules)
        {
            var areaKey = p.Area is "Q" or "QW" ? "Q" : p.Area is "M" or "MW" ? "M" : "DB";
            readDescriptors.Add((areaKey, p.DbNumber, p.ByteOrIndex, 1));
        }
        foreach (var (p, _) in aoReadRules)
        {
            var areaKey = p.Area is "Q" or "QW" ? "Q" : p.Area is "M" or "MW" ? "M" : "DB";
            readDescriptors.Add((areaKey, p.DbNumber, p.ByteOrIndex, 2));
        }

        if (readDescriptors.Count == 0) return (pendingWrites.Count, 0);

        var spans = BatchIoPlanner.CoalesceByteSpans(readDescriptors);
        foreach (var span in spans)
        {
            var dataType = span.Area switch
            {
                "Q" => DataType.Output,
                "M" => DataType.Memory,
                _ => DataType.DataBlock,
            };
            var rawBytes = plc.ReadBytes(dataType, span.DbNumber, span.StartByte, span.ByteCount);
            if (rawBytes is null || rawBytes.Length < span.ByteCount)
            {
                throw new IOException($"s7_read_bytes_short(area={span.Area},db={span.DbNumber},start={span.StartByte},count={span.ByteCount})");
            }

            foreach (var (p, slot) in doReadRules)
            {
                var areaKey = p.Area is "Q" or "QW" ? "Q" : p.Area is "M" or "MW" ? "M" : "DB";
                if (areaKey == span.Area &&
                    p.DbNumber == span.DbNumber &&
                    p.ByteOrIndex >= span.StartByte &&
                    p.ByteOrIndex < span.StartByte + rawBytes.Length)
                {
                    var b = rawBytes[p.ByteOrIndex - span.StartByte];
                    var bitSet = (b & (1 << p.BitIndex)) != 0;
                    SidecarPlcAddressParser.SetBit(doBits, slot, bitSet);
                }
            }

            foreach (var (p, slot) in aoReadRules)
            {
                var areaKey = p.Area is "Q" or "QW" ? "Q" : p.Area is "M" or "MW" ? "M" : "DB";
                if (areaKey == span.Area &&
                    p.DbNumber == span.DbNumber &&
                    p.ByteOrIndex >= span.StartByte &&
                    p.ByteOrIndex + 1 < span.StartByte + rawBytes.Length)
                {
                    var rel = p.ByteOrIndex - span.StartByte;
                    aoValues[slot] = BinaryPrimitives.ReadInt16BigEndian(rawBytes.AsSpan(rel, 2));
                }
            }
        }

        return (pendingWrites.Count, spans.Count);
    }

    private static (int WriteCount, int ReadSpanCount) SyncMitsubishiMcIo(
        MitsubishiClient mc,
        IoCycleFrame incoming,
        IReadOnlyList<SidecarIoMappingRule>? mappings,
        byte[] doBits,
        short[] aoValues,
        WriteOnChangeCache writeCache,
        bool allowForceRefresh,
        Func<bool> isAborted)
    {
        if (mappings is null || mappings.Count == 0) return (0, 0);

        var forceRefresh = writeCache.BeginCycleForceRefresh(allowForceRefresh);
        var writeCount = 0;
        var readCount = 0;
        foreach (var rule in mappings)
        {
            if (isAborted()) return (writeCount, readCount);
            if (!SidecarPlcAddressParser.TryParse(PlcAddressBrand.Mitsubishi, rule.PlcAddress, out var parsed) || parsed is null)
            {
                continue;
            }

            var kind = rule.Kind.ToUpperInvariant();
            if (!SidecarPlcAddressParser.IsDirectionCompatible(PlcAddressBrand.Mitsubishi, kind, parsed))
            {
                continue;
            }

            if (kind == "DI" && parsed.IsBit &&
                SidecarPlcAddressParser.TryResolveRuleBitSlot(rule, parsed, out var diSlot))
            {
                var val = SidecarPlcAddressParser.GetBit(incoming.BitPayload, diSlot);
                if (writeCache.ShouldWriteBit(parsed.Canonical, val, forceRefresh))
                {
                    if (isAborted()) return (writeCount, readCount);
                    var wr = mc.Write(parsed.Canonical, val);
                    if (!wr.IsSucceed)
                    {
                        throw new IOException($"mc3e_write_bit_failed({parsed.Canonical}): {SidecarDetailFormatter.Sanitize(wr.Err)}");
                    }
                    writeCount += 1;
                }
            }
            else if (kind == "DO" && parsed.IsBit &&
                SidecarPlcAddressParser.TryResolveRuleBitSlot(rule, parsed, out var doSlot))
            {
                var read = mc.ReadBoolean(parsed.Canonical);
                if (!read.IsSucceed)
                {
                    throw new IOException($"mc3e_read_bit_failed({parsed.Canonical}): {SidecarDetailFormatter.Sanitize(read.Err)}");
                }
                SidecarPlcAddressParser.SetBit(doBits, doSlot, read.Value);
                readCount += 1;
            }
            else if (kind == "AI" && !parsed.IsBit &&
                SidecarPlcAddressParser.TryResolveRuleAnalogSlot(rule, parsed, out var aiSlot))
            {
                var val = incoming.AnalogPayload[aiSlot];
                if (writeCache.ShouldWriteWord(parsed.Canonical, val, forceRefresh))
                {
                    if (isAborted()) return (writeCount, readCount);
                    var wr = mc.Write(parsed.Canonical, val);
                    if (!wr.IsSucceed)
                    {
                        throw new IOException($"mc3e_write_word_failed({parsed.Canonical}): {SidecarDetailFormatter.Sanitize(wr.Err)}");
                    }
                    writeCount += 1;
                }
            }
            else if (kind == "AO" && !parsed.IsBit &&
                SidecarPlcAddressParser.TryResolveRuleAnalogSlot(rule, parsed, out var aoSlot))
            {
                var read = mc.ReadInt16(parsed.Canonical);
                if (!read.IsSucceed)
                {
                    throw new IOException($"mc3e_read_word_failed({parsed.Canonical}): {SidecarDetailFormatter.Sanitize(read.Err)}");
                }
                aoValues[aoSlot] = read.Value;
                readCount += 1;
            }
        }
        return (writeCount, readCount);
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
            return (false, null, errText);
        }
    }

    private (bool IsRunning, bool CommOk, string? ErrorText) ProbeMitsubishiMcCpuRunning(MitsubishiClient mc)
    {
        var candidates = _cachedMitsubishiRunDevice is not null
            ? new[] { _cachedMitsubishiRunDevice }
            : new[] { "SM400", "M8000" };

        string? lastErr = null;
        foreach (var dev in candidates)
        {
            try
            {
                var res = mc.ReadBoolean(dev);
                if (res.IsSucceed)
                {
                    _cachedMitsubishiRunDevice ??= dev;
                    return (res.Value, true, null);
                }
                lastErr = SidecarDetailFormatter.Sanitize(res.Err);
            }
            catch (Exception ex)
            {
                lastErr = SidecarDetailFormatter.FormatException(ex);
            }
        }

        // Neither SM400 nor M8000 succeeded -> communication failure (NOT CPU STOP!)
        return (false, false, string.IsNullOrEmpty(lastErr) ? "mc3e_read_run_relay_failed" : lastErr);
    }

    private (bool IsRunning, bool CommOk, string? ErrorText) ProbeMxComCpuRunning(object comObj, Type comType)
    {
        var candidates = _cachedMitsubishiRunDevice is not null
            ? new[] { _cachedMitsubishiRunDevice }
            : new[] { "SM400", "M8000" };

        string? lastErr = null;
        foreach (var dev in candidates)
        {
            try
            {
                var args = new object[] { dev, 0 };
                var modifiers = new ParameterModifier(2);
                modifiers[1] = true;
                var rc = Convert.ToInt32(
                    comType.InvokeMember("GetDevice", BindingFlags.InvokeMethod, null, comObj, args, [modifiers], null, null) ?? -1);
                if (rc == 0)
                {
                    _cachedMitsubishiRunDevice ??= dev;
                    return (Convert.ToInt32(args[1]) != 0, true, null);
                }
                lastErr = $"mx_get_device_error({dev}):0x{rc:X8}";
            }
            catch (Exception ex)
            {
                lastErr = SidecarDetailFormatter.FormatException(ex);
            }
        }

        return (false, false, lastErr ?? "mx64_get_device_failed");
    }

    private static (int WriteCount, int ReadSpanCount) SyncMxComIo(
        object comObj,
        Type comType,
        IoCycleFrame incoming,
        IReadOnlyList<SidecarIoMappingRule>? mappings,
        byte[] doBits,
        short[] aoValues,
        WriteOnChangeCache writeCache,
        bool allowForceRefresh,
        Func<bool> isAborted)
    {
        if (mappings is null || mappings.Count == 0) return (0, 0);

        var forceRefresh = writeCache.BeginCycleForceRefresh(allowForceRefresh);
        var writeCount = 0;
        var readCount = 0;
        foreach (var rule in mappings)
        {
            if (isAborted()) return (writeCount, readCount);
            if (!SidecarPlcAddressParser.TryParse(PlcAddressBrand.Mitsubishi, rule.PlcAddress, out var parsed) || parsed is null)
            {
                continue;
            }

            var kind = rule.Kind.ToUpperInvariant();
            if (!SidecarPlcAddressParser.IsDirectionCompatible(PlcAddressBrand.Mitsubishi, kind, parsed))
            {
                continue;
            }

            if (kind == "DI" && parsed.IsBit &&
                SidecarPlcAddressParser.TryResolveRuleBitSlot(rule, parsed, out var diSlot))
            {
                var bitVal = SidecarPlcAddressParser.GetBit(incoming.BitPayload, diSlot);
                if (writeCache.ShouldWriteBit(parsed.Canonical, bitVal, forceRefresh))
                {
                    if (isAborted()) return (writeCount, readCount);
                    var rc = Convert.ToInt32(
                        comType.InvokeMember("SetDevice", BindingFlags.InvokeMethod, null, comObj, [parsed.Canonical, bitVal ? 1 : 0]) ?? -1);
                    if (rc != 0)
                    {
                        throw new IOException($"mx64_set_device_failed({parsed.Canonical}):0x{rc:X8}");
                    }
                    writeCount += 1;
                }
            }
            else if (kind == "DO" && parsed.IsBit &&
                SidecarPlcAddressParser.TryResolveRuleBitSlot(rule, parsed, out var doSlot))
            {
                var args = new object[] { parsed.Canonical, 0 };
                var modifiers = new ParameterModifier(2);
                modifiers[1] = true;
                var rc = Convert.ToInt32(
                    comType.InvokeMember("GetDevice", BindingFlags.InvokeMethod, null, comObj, args, [modifiers], null, null) ?? -1);
                if (rc != 0)
                {
                    throw new IOException($"mx64_get_device_failed({parsed.Canonical}):0x{rc:X8}");
                }
                SidecarPlcAddressParser.SetBit(doBits, doSlot, Convert.ToInt32(args[1]) != 0);
                readCount += 1;
            }
            else if (kind == "AI" && !parsed.IsBit &&
                SidecarPlcAddressParser.TryResolveRuleAnalogSlot(rule, parsed, out var aiSlot))
            {
                var val = incoming.AnalogPayload[aiSlot];
                if (writeCache.ShouldWriteWord(parsed.Canonical, val, forceRefresh))
                {
                    if (isAborted()) return (writeCount, readCount);
                    var rc = Convert.ToInt32(
                        comType.InvokeMember("SetDevice", BindingFlags.InvokeMethod, null, comObj, [parsed.Canonical, (int)val]) ?? -1);
                    if (rc != 0)
                    {
                        throw new IOException($"mx64_set_device_failed({parsed.Canonical}):0x{rc:X8}");
                    }
                    writeCount += 1;
                }
            }
            else if (kind == "AO" && !parsed.IsBit &&
                SidecarPlcAddressParser.TryResolveRuleAnalogSlot(rule, parsed, out var aoSlot))
            {
                var args = new object[] { parsed.Canonical, 0 };
                var modifiers = new ParameterModifier(2);
                modifiers[1] = true;
                var rc = Convert.ToInt32(
                    comType.InvokeMember("GetDevice", BindingFlags.InvokeMethod, null, comObj, args, [modifiers], null, null) ?? -1);
                if (rc != 0)
                {
                    throw new IOException($"mx64_get_device_failed({parsed.Canonical}):0x{rc:X8}");
                }
                aoValues[aoSlot] = checked((short)Math.Clamp(Convert.ToInt32(args[1]), short.MinValue, short.MaxValue));
                readCount += 1;
            }
        }
        return (writeCount, readCount);
    }

    private void WriteLiveHmiRegister(string plcAddress, short value)
    {
        if (_s7Client is not null && _s7Client.IsConnected &&
            SidecarPlcAddressParser.TryParse(PlcAddressBrand.Siemens, plcAddress, out var s7) && s7 is not null)
        {
            var dataType = ResolveSiemensDataType(s7.Area, defaultOutput: true);
            if (s7.IsBit)
            {
                _s7Client.WriteBit(dataType, s7.DbNumber, s7.ByteOrIndex, s7.BitIndex, value != 0);
            }
            else
            {
                _s7Client.Write(dataType, s7.DbNumber, s7.ByteOrIndex, value);
            }
            return;
        }

        if (_mcClient is not null &&
            SidecarPlcAddressParser.TryParse(PlcAddressBrand.Mitsubishi, plcAddress, out var mc) && mc is not null)
        {
            var wr = mc.IsBit
                ? _mcClient.Write(mc.Canonical, value != 0)
                : _mcClient.Write(mc.Canonical, value);
            if (!wr.IsSucceed)
            {
                throw new IOException($"mc3e_hmi_write_failed({mc.Canonical}): {SidecarDetailFormatter.Sanitize(wr.Err)}");
            }
            return;
        }

        if (_modbusClient is not null)
        {
            if (_modbusBrand == PlcAddressBrand.Modbus &&
                SidecarPlcAddressParser.TryParse(PlcAddressBrand.Modbus, plcAddress, out var mbGen) &&
                mbGen is not null &&
                SidecarPlcAddressParser.TryResolveGenericModbusAddress(mbGen, _modbusZeroBased, out var regKind, out var wireAddr))
            {
                if (regKind == ModbusRegisterKind.Coil)
                {
                    _modbusClient.WriteSingleCoil(wireAddr, value != 0);
                }
                else if (regKind == ModbusRegisterKind.HoldingRegister)
                {
                    _modbusClient.WriteSingleRegister(wireAddr, value);
                }
                return;
            }

            if (_modbusBrand == PlcAddressBrand.Mitsubishi &&
                SidecarPlcAddressParser.TryParse(PlcAddressBrand.Mitsubishi, plcAddress, out var mb) &&
                mb is not null &&
                SidecarPlcAddressParser.TryResolveModbusAddress(mb, out var isCoil, out var modbusOffset))
            {
                if (isCoil)
                {
                    if (mb.Area != "Y") _modbusClient.WriteSingleCoil(modbusOffset, value != 0);
                }
                else
                {
                    _modbusClient.WriteSingleRegister(modbusOffset, value);
                }
                return;
            }
        }

        if (_mx64ComObject is not null && _mx64ComType is not null &&
            SidecarPlcAddressParser.TryParse(PlcAddressBrand.Mitsubishi, plcAddress, out var mx) && mx is not null)
        {
            var payload = mx.IsBit ? (value != 0 ? 1 : 0) : (int)value;
            var rc = Convert.ToInt32(
                _mx64ComType.InvokeMember("SetDevice", BindingFlags.InvokeMethod, null, _mx64ComObject, [mx.Canonical, payload]) ?? -1);
            if (rc != 0)
            {
                throw new IOException($"mx64_hmi_write_failed({mx.Canonical}):0x{rc:X8}");
            }
        }
    }

    private short? ReadLiveHmiRegister(string plcAddress)
    {
        if (_s7Client is not null && _s7Client.IsConnected &&
            SidecarPlcAddressParser.TryParse(PlcAddressBrand.Siemens, plcAddress, out var s7) && s7 is not null)
        {
            var dataType = ResolveSiemensDataType(s7.Area);
            if (s7.IsBit)
            {
                var rawBit = _s7Client.Read(dataType, s7.DbNumber, s7.ByteOrIndex, VarType.Bit, 1, (byte)s7.BitIndex);
                return rawBit is bool bVal ? (short)(bVal ? 1 : 0) : null;
            }
            var raw = _s7Client.Read(dataType, s7.DbNumber, s7.ByteOrIndex, VarType.Int, 1);
            return raw is short sVal ? sVal : null;
        }

        if (_mcClient is not null &&
            SidecarPlcAddressParser.TryParse(PlcAddressBrand.Mitsubishi, plcAddress, out var mc) && mc is not null)
        {
            if (mc.IsBit)
            {
                var bRes = _mcClient.ReadBoolean(mc.Canonical);
                if (!bRes.IsSucceed)
                {
                    throw new IOException($"mc3e_hmi_read_failed({mc.Canonical}): {SidecarDetailFormatter.Sanitize(bRes.Err)}");
                }
                return (short)(bRes.Value ? 1 : 0);
            }
            var res = _mcClient.ReadInt16(mc.Canonical);
            if (!res.IsSucceed)
            {
                throw new IOException($"mc3e_hmi_read_failed({mc.Canonical}): {SidecarDetailFormatter.Sanitize(res.Err)}");
            }
            return res.Value;
        }

        if (_modbusClient is not null)
        {
            if (_modbusBrand == PlcAddressBrand.Modbus &&
                SidecarPlcAddressParser.TryParse(PlcAddressBrand.Modbus, plcAddress, out var mbGen) &&
                mbGen is not null &&
                SidecarPlcAddressParser.TryResolveGenericModbusAddress(mbGen, _modbusZeroBased, out var regKind, out var wireAddr))
            {
                return regKind switch
                {
                    ModbusRegisterKind.Coil => (short)(_modbusClient.ReadCoils(wireAddr, 1)[0] ? 1 : 0),
                    ModbusRegisterKind.DiscreteInput => (short)(_modbusClient.ReadDiscreteInputs(wireAddr, 1)[0] ? 1 : 0),
                    ModbusRegisterKind.HoldingRegister => _modbusClient.ReadHoldingRegisters(wireAddr, 1)[0],
                    ModbusRegisterKind.InputRegister => _modbusClient.ReadInputRegisters(wireAddr, 1)[0],
                    _ => null,
                };
            }

            if (_modbusBrand == PlcAddressBrand.Mitsubishi &&
                SidecarPlcAddressParser.TryParse(PlcAddressBrand.Mitsubishi, plcAddress, out var mb) &&
                mb is not null &&
                SidecarPlcAddressParser.TryResolveModbusAddress(mb, out var isCoil, out var modbusOffset))
            {
                return isCoil
                    ? (short)(_modbusClient.ReadCoils(modbusOffset, 1)[0] ? 1 : 0)
                    : _modbusClient.ReadHoldingRegisters(modbusOffset, 1)[0];
            }
        }

        if (_mx64ComObject is not null && _mx64ComType is not null &&
            SidecarPlcAddressParser.TryParse(PlcAddressBrand.Mitsubishi, plcAddress, out var mx) && mx is not null)
        {
            var args = new object[] { mx.Canonical, 0 };
            var modifiers = new ParameterModifier(2);
            modifiers[1] = true;
            var rc = Convert.ToInt32(
                _mx64ComType.InvokeMember("GetDevice", BindingFlags.InvokeMethod, null, _mx64ComObject, args, [modifiers], null, null) ?? -1);
            if (rc != 0)
            {
                throw new IOException($"mx64_hmi_read_failed({mx.Canonical}):0x{rc:X8}");
            }
            return checked((short)Math.Clamp(Convert.ToInt32(args[1]), short.MinValue, short.MaxValue));
        }

        return null;
    }

    private void CloseLiveClients()
    {
        lock (_clientCloseLock)
        {
            try { _s7Client?.Close(); } catch { /* ignore */ }
            _s7Client = null;

            try { _mcClient?.Close(); } catch { /* ignore */ }
            _mcClient = null;

            try { _modbusClient?.Close(); } catch { /* ignore */ }
            _modbusClient = null;
        }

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
        _s7DisableMultiWrite = false;
        _firstLiveCycleLogged = false;
        _lastSlowCycleLogTimestamp = 0;
        _hmiCache.Clear();
        _writeCache.Clear();
        _cachedMitsubishiRunDevice = null;
    }

    public void Dispose()
    {
        CloseLiveClients();
    }
}

/// <summary>
/// Strictly read-only PLC auto-detection prober invoked via `--probe-plc <host[:port]>`.
/// When no explicit port is given, concurrently probes standard ports 102 (Siemens S7),
/// 5000 (Mitsubishi MC 3E), and 502 (Generic Modbus TCP); when `IP:Port` is given
/// (e.g. `192.168.1.10:5020`), runs read-only S7/MC/Modbus protocol identification against
/// that exact forwarded port without ever writing a single coil or register.
/// </summary>
public static class PlcAutoProber
{
    public static async Task<PlcAutoProbeReport> ProbeHostAsync(
        string rawTarget,
        CancellationToken cancellationToken = default)
    {
        if (!PlcProbeTargetParser.TryParse(rawTarget, out var host, out var explicitPort))
        {
            var fallbackHost = string.IsNullOrWhiteSpace(rawTarget) ? "127.0.0.1" : rawTarget.Trim();
            return new PlcAutoProbeReport(
                Host: fallbackHost,
                TimestampIso: DateTimeOffset.UtcNow.ToString("O"),
                RecommendedDriver: null,
                FallbackToGenericModbus: false,
                Summary: $"目标地址 \"{fallbackHost}\" 格式非法或不属于本机/局域网私有地址（纯离线机房边界禁止探测公网地址）。",
                Candidates: []);
        }

        var localIps = SidecarEnvProbe.GetLocalIpv4Addresses();
        var isLocal = SidecarEnvProbe.IsLocalHostAddress(host, localIps);

        if (explicitPort is int customPort)
        {
            if (!TryQuickTcpConnect(host, customPort, timeoutMs: 1200, cancellationToken, out var tcpRttMs))
            {
                var unreachable = new PlcAutoProbeCandidate[]
                {
                    new(isLocal ? "SIEMENS_PLCSIM" : "SIEMENS_S7_TCP", "西门子 S7 协议", customPort, false, false, "none", null, $"端口 {customPort} 未响应"),
                    new("MITSUBISHI_MC_TCP", "三菱 MC 3E (SLMP)", customPort, false, false, "none", null, $"端口 {customPort} 未响应"),
                    new("GENERIC_MODBUS_TCP", "通用 Modbus TCP（兜底）", customPort, false, false, "none", null, $"端口 {customPort} 未响应"),
                };
                return PlcAutoProbeClassifier.BuildReport(host, unreachable, customPort);
            }

            var s7Custom = Task.Run(() => ProbeSiemens(host, customPort, isLocal, isCustomPort: true, preCheckedRttMs: tcpRttMs, cancellationToken), cancellationToken);
            var mcCustom = Task.Run(() => ProbeMitsubishiMc(host, customPort, isCustomPort: true, preCheckedRttMs: tcpRttMs, cancellationToken), cancellationToken);
            var mbCustom = Task.Run(() => ProbeGenericModbus(host, customPort, isCustomPort: true, preCheckedRttMs: tcpRttMs, cancellationToken), cancellationToken);
            var customCandidates = await Task.WhenAll(s7Custom, mcCustom, mbCustom);
            return PlcAutoProbeClassifier.BuildReport(host, customCandidates, customPort);
        }

        var s7Task = Task.Run(() => ProbeSiemens(host, 102, isLocal, isCustomPort: false, preCheckedRttMs: null, cancellationToken), cancellationToken);
        var mcTask = Task.Run(() => ProbeMitsubishiMc(host, 5000, isCustomPort: false, preCheckedRttMs: null, cancellationToken), cancellationToken);
        var modbusTask = Task.Run(() => ProbeGenericModbus(host, 502, isCustomPort: false, preCheckedRttMs: null, cancellationToken), cancellationToken);

        var candidates = await Task.WhenAll(s7Task, mcTask, modbusTask);
        return PlcAutoProbeClassifier.BuildReport(host, candidates);
    }

    private static bool TryQuickTcpConnect(string host, int port, int timeoutMs, CancellationToken ct, out double rttMs)
    {
        var sw = Stopwatch.StartNew();
        try
        {
            using var tcp = new TcpClient();
            using var linked = CancellationTokenSource.CreateLinkedTokenSource(ct);
            linked.CancelAfter(timeoutMs);
            tcp.ConnectAsync(host, port, linked.Token).AsTask().GetAwaiter().GetResult();
            sw.Stop();
            rttMs = Math.Round(sw.Elapsed.TotalMilliseconds, 1);
            return true;
        }
        catch
        {
            sw.Stop();
            rttMs = 0;
            return false;
        }
    }

    private static PlcAutoProbeCandidate ProbeSiemens(
        string host,
        int port,
        bool isLocal,
        bool isCustomPort,
        double? preCheckedRttMs,
        CancellationToken ct)
    {
        // Local loopback host on standard port 102: inspect owner to distinguish NetToPLCSim vs S7DOS
        if (isLocal && port == 102)
        {
            var probe = SidecarEnvProbe.InspectPort102(host);
            if (probe.OwnerKind == Port102OwnerKinds.S7Dos)
            {
                return new PlcAutoProbeCandidate(
                    Driver: "SIEMENS_PLCSIM",
                    Label: "西门子 S7 (102)",
                    Port: 102,
                    Reachable: false,
                    Recommended: false,
                    Confidence: "none",
                    DetectedModel: "S7DOS 占用冲突",
                    Detail: $"本机 102 端口正被 {probe.OwnerProcessName ?? "s7oiehsx64"} (S7DOS) 占用，并非 NetToPLCSim");
            }
            if (probe.OwnerKind == Port102OwnerKinds.NetToPlcSim)
            {
                return new PlcAutoProbeCandidate(
                    Driver: "SIEMENS_PLCSIM",
                    Label: "西门子博途仿真 (NetToPLCSim)",
                    Port: 102,
                    Reachable: true,
                    Recommended: false,
                    Confidence: "high",
                    DetectedModel: "S7-1200/1500 · NetToPLCSim",
                    Detail: $"检测到本机 NetToPLCSim (PID {probe.OwnerPid}) 监听 {host}:102",
                    SiemensCpuModel: "S7_1200",
                    Rack: 0,
                    Slot: 1,
                    RttMs: 1.0);
            }
        }

        double rttMs;
        if (preCheckedRttMs.HasValue)
        {
            rttMs = preCheckedRttMs.Value;
        }
        else if (!TryQuickTcpConnect(host, port, timeoutMs: 1200, ct, out rttMs))
        {
            return new PlcAutoProbeCandidate(
                Driver: isLocal && port == 102 ? "SIEMENS_PLCSIM" : "SIEMENS_S7_TCP",
                Label: "西门子 S7 协议",
                Port: port,
                Reachable: false,
                Recommended: false,
                Confidence: "none",
                DetectedModel: null,
                Detail: $"端口 {port} 未响应");
        }

        // Read-only S7 TSAP & status handshake across common Siemens CPU models
        var attempts = new (CpuType Cpu, string ModelKey, string DisplayName, short Rack, short Slot)[]
        {
            (CpuType.S71200, "S7_1200", "S7-1200 / S7-1500", 0, 1),
            (CpuType.S7200Smart, "S7_200_SMART", "S7-200 SMART", 0, 1),
            (CpuType.S7300, "S7_300", "S7-300 / S7-400", 0, 2),
        };

        foreach (var (cpu, modelKey, displayName, rack, slot) in attempts)
        {
            if (ct.IsCancellationRequested) break;
            try
            {
                var plc = port == 102
                    ? new Plc(cpu, host, rack, slot)
                    : new Plc(cpu, host, port, rack, slot);
                plc.ReadTimeout = 900;
                plc.WriteTimeout = 900;
                try
                {
                    plc.Open();
                    if (!plc.IsConnected) continue;
                    string statusNote;
                    try
                    {
                        var st = plc.ReadStatus();
                        statusNote = st == 0x08 ? "CPU RUN" : "CPU STOP";
                    }
                    catch
                    {
                        statusNote = "S7 握手通（请确认勾选 PUT/GET）";
                    }

                    return new PlcAutoProbeCandidate(
                        Driver: isLocal && port == 102 ? "SIEMENS_PLCSIM" : "SIEMENS_S7_TCP",
                        Label: isLocal && port == 102 ? "西门子博途仿真 (PLCSIM)" : "西门子实体 PLC (S7)",
                        Port: port,
                        Reachable: true,
                        Recommended: false,
                        Confidence: "high",
                        DetectedModel: displayName,
                        Detail: $"{displayName} (Rack={rack}, Slot={slot}) · {statusNote}",
                        SiemensCpuModel: modelKey,
                        Rack: rack,
                        Slot: slot,
                        RttMs: rttMs);
                }
                finally
                {
                    try { plc.Close(); } catch { /* ignore */ }
                }
            }
            catch
            {
                // try next TSAP profile
            }
        }

        // On a custom port (e.g. 5020), an open TCP socket alone MUST NOT falsely claim S7
        if (isCustomPort)
        {
            return new PlcAutoProbeCandidate(
                Driver: "SIEMENS_S7_TCP",
                Label: "西门子实体 PLC (S7)",
                Port: port,
                Reachable: false,
                Recommended: false,
                Confidence: "none",
                DetectedModel: null,
                Detail: $"端口 {port} 未响应 S7 协议握手");
        }

        return new PlcAutoProbeCandidate(
            Driver: isLocal ? "SIEMENS_PLCSIM" : "SIEMENS_S7_TCP",
            Label: "西门子实体 PLC (S7)",
            Port: port,
            Reachable: true,
            Recommended: false,
            Confidence: "medium",
            DetectedModel: "S7 设备（需核对机架/槽位或 PUT/GET）",
            Detail: $"端口 {port} 可达，但标准 Rack/Slot 握手被拒，请检查机架槽位与 PUT/GET 权限",
            SiemensCpuModel: "S7_1200",
            Rack: 0,
            Slot: 1,
            RttMs: rttMs);
    }

    private static PlcAutoProbeCandidate ProbeMitsubishiMc(
        string host,
        int port,
        bool isCustomPort,
        double? preCheckedRttMs,
        CancellationToken ct)
    {
        double rttMs;
        if (preCheckedRttMs.HasValue)
        {
            rttMs = preCheckedRttMs.Value;
        }
        else if (!TryQuickTcpConnect(host, port, timeoutMs: 1200, ct, out rttMs))
        {
            return new PlcAutoProbeCandidate(
                Driver: "MITSUBISHI_MC_TCP",
                Label: "三菱 MC 3E (SLMP)",
                Port: port,
                Reachable: false,
                Recommended: false,
                Confidence: "none",
                DetectedModel: null,
                Detail: $"端口 {port} 未响应");
        }

        var mc = new MitsubishiClient(MitsubishiVersion.Qna_3E, host, port);
        try
        {
            var open = mc.Open();
            if (open.IsSucceed)
            {
                var sm400 = mc.ReadBoolean("SM400");
                if (sm400.IsSucceed)
                {
                    return new PlcAutoProbeCandidate(
                        Driver: "MITSUBISHI_MC_TCP",
                        Label: "三菱实体 PLC (MC 3E)",
                        Port: port,
                        Reachable: true,
                        Recommended: false,
                        Confidence: "high",
                        DetectedModel: "FX5U / iQ-R (SM400)",
                        Detail: $"MC 3E SLMP 握手成功 · SM400={(sm400.Value ? "RUN" : "STOP")}",
                        RttMs: rttMs);
                }
                var m8000 = mc.ReadBoolean("M8000");
                if (m8000.IsSucceed)
                {
                    return new PlcAutoProbeCandidate(
                        Driver: "MITSUBISHI_MC_TCP",
                        Label: "三菱实体 PLC (MC 3E)",
                        Port: port,
                        Reachable: true,
                        Recommended: false,
                        Confidence: "high",
                        DetectedModel: "FX3U-ENET (M8000)",
                        Detail: $"MC 3E SLMP 握手成功 · M8000={(m8000.Value ? "RUN" : "STOP")}",
                        RttMs: rttMs);
                }
            }
        }
        catch
        {
            // fall through
        }
        finally
        {
            try { mc.Close(); } catch { /* ignore */ }
        }

        if (isCustomPort)
        {
            return new PlcAutoProbeCandidate(
                Driver: "MITSUBISHI_MC_TCP",
                Label: "三菱实体 PLC (MC 3E)",
                Port: port,
                Reachable: false,
                Recommended: false,
                Confidence: "none",
                DetectedModel: null,
                Detail: $"端口 {port} 未响应 MC 3E SLMP 帧");
        }

        return new PlcAutoProbeCandidate(
            Driver: "MITSUBISHI_MC_TCP",
            Label: "三菱实体 PLC (MC 3E)",
            Port: port,
            Reachable: true,
            Recommended: false,
            Confidence: "medium",
            DetectedModel: $"三菱 MC 端口 {port} 可达",
            Detail: $"端口 {port} 已开放，请确认 PLC 以太网参数已勾选 SLMP Binary 3E 帧",
            RttMs: rttMs);
    }

    private static PlcAutoProbeCandidate ProbeGenericModbus(
        string host,
        int port,
        bool isCustomPort,
        double? preCheckedRttMs,
        CancellationToken ct)
    {
        double rttMs;
        if (preCheckedRttMs.HasValue)
        {
            rttMs = preCheckedRttMs.Value;
        }
        else if (!TryQuickTcpConnect(host, port, timeoutMs: 1200, ct, out rttMs))
        {
            return new PlcAutoProbeCandidate(
                Driver: "GENERIC_MODBUS_TCP",
                Label: "通用 Modbus TCP（兜底）",
                Port: port,
                Reachable: false,
                Recommended: false,
                Confidence: "none",
                DetectedModel: null,
                Detail: $"端口 {port} 未响应");
        }

        using var mb = new ModbusTcpFrameClient(host, port, unitId: 1, ioTimeoutMs: 900);
        try
        {
            mb.Connect(connectTimeoutMs: 1200, ct);
            var (dataOk, modbusExceptionSeen, protocolMismatch, lastError) = ProbeModbusMbapEndpoint(mb);
            if (dataOk)
            {
                return new PlcAutoProbeCandidate(
                    Driver: "GENERIC_MODBUS_TCP",
                    Label: "通用 Modbus TCP（兜底）",
                    Port: port,
                    Reachable: true,
                    Recommended: false,
                    Confidence: "high",
                    DetectedModel: $"标准 Modbus TCP 从站 (Unit #1 · :{port})",
                    Detail: $"端口 {port} Modbus TCP 只读探测通过（FC03/FC01 响应正常），可用于汇川/信捷/台达/施耐德/CODESYS 及任意通用 PLC",
                    ModbusUnitId: 1,
                    RttMs: rttMs);
            }

            if (modbusExceptionSeen)
            {
                return new PlcAutoProbeCandidate(
                    Driver: "GENERIC_MODBUS_TCP",
                    Label: "通用 Modbus TCP（兜底）",
                    Port: port,
                    Reachable: true,
                    Recommended: false,
                    Confidence: "medium",
                    DetectedModel: $"标准 Modbus TCP 从站 (Unit #1 · :{port})",
                    Detail: $"端口 {port} 返回了合法 Modbus 异常帧（说明从站支持 Modbus TCP，但地址 0 未开放；连接后请选用对应品牌偏移预设）",
                    ModbusUnitId: 1,
                    RttMs: rttMs);
            }

            // On custom ports (or when peer returned non-Modbus/invalid MBAP bytes on port 502),
            // an open TCP socket alone MUST NOT falsely claim Modbus TCP.
            if (isCustomPort || protocolMismatch)
            {
                return new PlcAutoProbeCandidate(
                    Driver: "GENERIC_MODBUS_TCP",
                    Label: "通用 Modbus TCP（兜底）",
                    Port: port,
                    Reachable: false,
                    Recommended: false,
                    Confidence: "none",
                    DetectedModel: null,
                    Detail: $"端口 {port} 已开放，但未响应合法 Modbus TCP (MBAP) 帧（{lastError ?? "无响应"}）");
            }

            // Standard port 502 timed out without protocol garbage: could be a Modbus PLC using Unit ID != 1
            return new PlcAutoProbeCandidate(
                Driver: "GENERIC_MODBUS_TCP",
                Label: "通用 Modbus TCP（兜底）",
                Port: port,
                Reachable: true,
                Recommended: false,
                Confidence: "low",
                DetectedModel: $"端口 502 可达（Unit #1 无应答）",
                Detail: $"标准 Modbus 端口 502 已开放，但 Unit #1 未返回数据（常见原因：从站 Unit ID 非 1；请连接后核对站号）",
                ModbusUnitId: 1,
                RttMs: rttMs);
        }
        catch (Exception ex)
        {
            return new PlcAutoProbeCandidate(
                Driver: "GENERIC_MODBUS_TCP",
                Label: "通用 Modbus TCP（兜底）",
                Port: port,
                Reachable: false,
                Recommended: false,
                Confidence: "none",
                DetectedModel: null,
                Detail: $"端口 {port} Modbus 只读探测失败：{SidecarDetailFormatter.FormatException(ex)}");
        }
    }

    private static (bool DataOk, bool ModbusExceptionSeen, bool ProtocolMismatch, string? LastError) ProbeModbusMbapEndpoint(
        ModbusTcpFrameClient mb)
    {
        var modbusExceptionSeen = false;
        var protocolMismatch = false;
        string? lastError = null;

        try
        {
            _ = mb.ReadHoldingRegisters(0, 1);
            return (true, false, false, null);
        }
        catch (IOException ex)
        {
            lastError = ex.Message;
            if (ex.Message.StartsWith("modbus_exception(", StringComparison.Ordinal))
            {
                modbusExceptionSeen = true;
            }
            else if (ex.Message.StartsWith("modbus_invalid_mbap_header", StringComparison.Ordinal) ||
                ex.Message.StartsWith("modbus_tx_id_mismatch", StringComparison.Ordinal) ||
                ex.Message.StartsWith("modbus_tcp_peer_closed", StringComparison.Ordinal))
            {
                protocolMismatch = true;
            }
        }
        catch (Exception ex)
        {
            lastError = SidecarDetailFormatter.FormatException(ex);
        }

        if (protocolMismatch)
        {
            return (false, false, true, lastError);
        }

        try
        {
            _ = mb.ReadCoils(0, 1);
            return (true, false, false, null);
        }
        catch (IOException ex)
        {
            lastError = ex.Message;
            if (ex.Message.StartsWith("modbus_exception(", StringComparison.Ordinal))
            {
                modbusExceptionSeen = true;
            }
            else if (ex.Message.StartsWith("modbus_invalid_mbap_header", StringComparison.Ordinal) ||
                ex.Message.StartsWith("modbus_tx_id_mismatch", StringComparison.Ordinal) ||
                ex.Message.StartsWith("modbus_tcp_peer_closed", StringComparison.Ordinal))
            {
                protocolMismatch = true;
            }
        }
        catch (Exception ex)
        {
            lastError = SidecarDetailFormatter.FormatException(ex);
        }

        return (false, modbusExceptionSeen, protocolMismatch, lastError);
    }
}
