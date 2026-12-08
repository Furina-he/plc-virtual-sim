using System.Diagnostics;
using System.Reflection;
using PlcSidecar.Protocol;

namespace PlcSidecar.Host.Mx86;

/// <summary>
/// Dedicated 32-bit (x86) STA driver isolating Mitsubishi MX Component v4 COM calls
/// (`ActUtlType.ActUtlType`). Zero proprietary Mitsubishi DLLs are referenced or bundled;
/// COM activation uses late-bound reflection strictly on the single STA worker thread.
/// </summary>
public sealed class MxComponentV4StaDriver : IPlcBridgeDriver, IDisposable
{
    private readonly bool _mockMode;
    private readonly LoopbackMockPlcAdapter _mockAdapter = new();
    private readonly Dictionary<ushort, short> _hmiCache = new();
    private readonly Queue<SidecarConnectionEvent> _pendingStateEvents = new();

    private SidecarHandshakeConfig? _activeConfig;
    private object? _comInstance;
    private Type? _comType;
    private int _cyclesSinceCpuPoll;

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
        if (State == nextState) return;
        State = nextState;
        _pendingStateEvents.Enqueue(new SidecarConnectionEvent(
            SessionEpoch,
            nextState,
            code,
            Detail: detail,
            FailureStage: failureStage,
            RawError: rawError));
    }

    public MxComponentV4StaDriver(bool mockMode)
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
        CloseCom();
        SessionEpoch = config.SessionEpoch;
        _activeConfig = config;

        if (!PlcDriverKindParser.TryParse(config.Driver, out var parsedDriver))
        {
            State = PlcConnectionState.Configured;
            return new SidecarConnectionEvent(
                SessionEpoch,
                State,
                SidecarDiagnosticCodes.ConnectionFailed,
                Detail: $"Unsupported driver '{config.Driver}'");
        }

        if (_mockMode || parsedDriver == PlcDriverKind.BuiltinIec)
        {
            var evt = _mockAdapter.ApplyHandshake(config);
            State = evt.State;
            return evt;
        }

        if (HardwareIsolationGuard.IsTestOrMockEnvironment())
        {
            State = PlcConnectionState.DisconnectedFrozen;
            return new SidecarConnectionEvent(
                SessionEpoch,
                State,
                SidecarDiagnosticCodes.LivePlcHardwareForbiddenInTestMode);
        }

        if (parsedDriver != PlcDriverKind.MitsubishiGxSim2)
        {
            State = PlcConnectionState.Configured;
            return new SidecarConnectionEvent(
                SessionEpoch,
                State,
                SidecarDiagnosticCodes.DriverNotSupportedOnArch,
                Detail: "plc-bridge-mx86.exe is dedicated to 32-bit MITSUBISHI_GX_SIM2 (MX Component v4)");
        }

        if (!OperatingSystem.IsWindows())
        {
            State = PlcConnectionState.Configured;
            return new SidecarConnectionEvent(
                SessionEpoch,
                State,
                SidecarDiagnosticCodes.MxComponentMissing,
                Detail: "32-bit MX Component v4 COM is only supported on Windows");
        }

        var comType = Type.GetTypeFromProgID("ActUtlType.ActUtlType");
        if (comType is null)
        {
            State = PlcConnectionState.Configured;
            return new SidecarConnectionEvent(
                SessionEpoch,
                State,
                SidecarDiagnosticCodes.MxComponentMissing,
                Detail: "ActUtlType.ActUtlType (32-bit MX Component v4) is not registered on host");
        }

        var sw = Stopwatch.StartNew();
        try
        {
            var instance = Activator.CreateInstance(comType);
            if (instance is null)
            {
                sw.Stop();
                State = PlcConnectionState.Configured;
                return new SidecarConnectionEvent(
                    SessionEpoch,
                    State,
                    SidecarDiagnosticCodes.MxComponentMissing,
                    FailureStage: SidecarConnectionStages.BridgeCheck,
                    RawError: "mx86_activator_returned_null",
                    HandshakeDurationMs: Math.Round(sw.Elapsed.TotalMilliseconds, 1));
            }

            var station = config.LogicalStationNumber ?? 1;
            comType.InvokeMember(
                "ActLogicalStationNumber",
                BindingFlags.SetProperty,
                null,
                instance,
                [station]);

            var openCode = Convert.ToInt32(
                comType.InvokeMember("Open", BindingFlags.InvokeMethod, null, instance, null) ?? -1);
            if (openCode != 0)
            {
                sw.Stop();
                State = PlcConnectionState.Configured;
                return new SidecarConnectionEvent(
                    SessionEpoch,
                    State,
                    SidecarDiagnosticCodes.ConnectionFailed,
                    Detail: $"MX Component v4 Open() returned 0x{openCode:X8} (station {station})",
                    FailureStage: SidecarConnectionStages.PlcHandshake,
                    RawError: $"mx_open_error:0x{openCode:X8}(station={station})",
                    HandshakeDurationMs: Math.Round(sw.Elapsed.TotalMilliseconds, 1));
            }

            _comInstance = instance;
            _comType = comType;
            _cyclesSinceCpuPoll = 0;
            var cpuRunning = ProbeMxCpuRunning(instance, comType);
            sw.Stop();
            State = cpuRunning ? PlcConnectionState.PlcRunSynced : PlcConnectionState.BridgeReady;
            return new SidecarConnectionEvent(
                SessionEpoch,
                State,
                cpuRunning ? SidecarDiagnosticCodes.Ok : SidecarDiagnosticCodes.PlcCpuStopped,
                Detail: $"MX Component v4 x86 STA Station #{station}",
                HandshakeDurationMs: Math.Round(sw.Elapsed.TotalMilliseconds, 1));
        }
        catch (Exception ex)
        {
            sw.Stop();
            var errText = SidecarDetailFormatter.FormatException(ex);
            Console.Error.WriteLine($"[mx86] sta_connect_error: {errText}");
            State = PlcConnectionState.Configured;
            return new SidecarConnectionEvent(
                SessionEpoch,
                State,
                SidecarDiagnosticCodes.ConnectionFailed,
                Detail: $"MX v4 STA activation error ({errText})",
                FailureStage: SidecarConnectionStages.PlcHandshake,
                RawError: errText,
                HandshakeDurationMs: Math.Round(sw.Elapsed.TotalMilliseconds, 1));
        }
    }

    public byte[]? HandleBinaryFrame(ReadOnlySpan<byte> frameBytes)
    {
        if (frameBytes.IsEmpty) return null;

        if (_mockMode || _comInstance is null || _comType is null)
        {
            return _mockAdapter.HandleBinaryFrame(frameBytes);
        }

        return (SidecarFrameType)frameBytes[0] switch
        {
            SidecarFrameType.IoCycle => HandleStaIoCycle(SidecarFrameCodec.DecodeIoCycle(frameBytes)),
            SidecarFrameType.HmiRegDelta => HandleStaHmiDelta(SidecarFrameCodec.DecodeHmiRegDelta(frameBytes)),
            _ => null,
        };
    }

    public void FreezeOnDisconnect()
    {
        CloseCom();
        _mockAdapter.FreezeOnDisconnect();
        State = PlcConnectionState.DisconnectedFrozen;
    }

    private byte[]? HandleStaIoCycle(IoCycleFrame incoming)
    {
        if (incoming.SessionEpoch != SessionEpoch) return null;

        var doBits = new byte[SidecarProtocolConstants.BitPayloadBytes];
        var aoValues = new short[SidecarProtocolConstants.AnalogChannelCount];

        if (_comInstance is null || _comType is null)
        {
            return SidecarFrameCodec.EncodeIoCycle(new IoCycleFrame(SessionEpoch, incoming.Tick, doBits, aoValues));
        }

        // Poll actual PLC RUN/STOP status via SM400 / M8000 on STA worker thread
        var shouldPollCpu = State == PlcConnectionState.BridgeReady || (++_cyclesSinceCpuPoll >= 5);
        if (shouldPollCpu)
        {
            _cyclesSinceCpuPoll = 0;
            try
            {
                var running = ProbeMxCpuRunning(_comInstance, _comType);
                if (running)
                {
                    TransitionLiveState(PlcConnectionState.PlcRunSynced, SidecarDiagnosticCodes.Ok);
                }
                else
                {
                    TransitionLiveState(PlcConnectionState.BridgeReady, SidecarDiagnosticCodes.PlcCpuStopped);
                }
            }
            catch (Exception ex)
            {
                var errText = SidecarDetailFormatter.FormatException(ex);
                Console.Error.WriteLine($"[mx86] sta_cpu_poll_error: {errText}");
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
        if (mappings is not null)
        {
            try
            {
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
                        var bit = SidecarPlcAddressParser.GetBit(incoming.BitPayload, diSlot) ? 1 : 0;
                        _comType.InvokeMember("SetDevice", BindingFlags.InvokeMethod, null, _comInstance, [parsed.Canonical, bit]);
                    }
                    else if (kind == "DO" && parsed.IsBit &&
                        SidecarPlcAddressParser.TryResolveRuleBitSlot(rule, parsed, out var doSlot))
                    {
                        var args = new object[] { parsed.Canonical, 0 };
                        var mods = new ParameterModifier(2);
                        mods[1] = true;
                        _comType.InvokeMember("GetDevice", BindingFlags.InvokeMethod, null, _comInstance, args, [mods], null, null);
                        SidecarPlcAddressParser.SetBit(doBits, doSlot, Convert.ToInt32(args[1]) != 0);
                    }
                    else if (kind == "AI" && !parsed.IsBit &&
                        SidecarPlcAddressParser.TryResolveRuleAnalogSlot(rule, parsed, out var aiSlot))
                    {
                        _comType.InvokeMember(
                            "SetDevice",
                            BindingFlags.InvokeMethod,
                            null,
                            _comInstance,
                            [parsed.Canonical, (int)incoming.AnalogPayload[aiSlot]]);
                    }
                    else if (kind == "AO" && !parsed.IsBit &&
                        SidecarPlcAddressParser.TryResolveRuleAnalogSlot(rule, parsed, out var aoSlot))
                    {
                        var args = new object[] { parsed.Canonical, 0 };
                        var mods = new ParameterModifier(2);
                        mods[1] = true;
                        _comType.InvokeMember("GetDevice", BindingFlags.InvokeMethod, null, _comInstance, args, [mods], null, null);
                        aoValues[aoSlot] = checked((short)Math.Clamp(Convert.ToInt32(args[1]), short.MinValue, short.MaxValue));
                    }
                }
            }
            catch (Exception ex)
            {
                var errText = SidecarDetailFormatter.FormatException(ex);
                Console.Error.WriteLine($"[mx86] sta_io_cycle_error: {errText}");
                TransitionLiveState(
                    PlcConnectionState.DisconnectedFrozen,
                    SidecarDiagnosticCodes.ConnectionFailed,
                    detail: errText,
                    failureStage: SidecarConnectionStages.IoCycleSync,
                    rawError: errText);
                FreezeOnDisconnect();
                return null;
            }
        }

        return SidecarFrameCodec.EncodeIoCycle(new IoCycleFrame(SessionEpoch, incoming.Tick, doBits, aoValues));
    }

    private static bool ProbeMxCpuRunning(object comObj, Type comType)
    {
        foreach (var dev in new[] { "SM400", "M8000" })
        {
            try
            {
                var args = new object[] { dev, 0 };
                var mods = new ParameterModifier(2);
                mods[1] = true;
                var rc = Convert.ToInt32(
                    comType.InvokeMember("GetDevice", BindingFlags.InvokeMethod, null, comObj, args, [mods], null, null) ?? -1);
                if (rc == 0 && Convert.ToInt32(args[1]) != 0)
                {
                    return true;
                }
            }
            catch { /* try next */ }
        }
        return false;
    }

    private byte[]? HandleStaHmiDelta(HmiRegDeltaFrame incoming)
    {
        if (incoming.SessionEpoch != SessionEpoch || _comInstance is null || _comType is null)
        {
            return null;
        }

        var outbound = new List<HmiRegDeltaEntry>();
        var bindings = _activeConfig?.HmiBindings?.ToDictionary(b => b.RegIndex, b => b.PlcAddress)
            ?? new Dictionary<ushort, string>();

        try
        {
            foreach (var entry in incoming.Entries)
            {
                _hmiCache[entry.RegIndex] = entry.Value;
                if (bindings.TryGetValue(entry.RegIndex, out var addr) &&
                    SidecarPlcAddressParser.TryParse(PlcAddressBrand.Mitsubishi, addr, out var parsed) &&
                    parsed is not null)
                {
                    _comType.InvokeMember("SetDevice", BindingFlags.InvokeMethod, null, _comInstance, [parsed.Canonical, (int)entry.Value]);
                }
            }

            foreach (var (regIdx, addr) in bindings)
            {
                if (!SidecarPlcAddressParser.TryParse(PlcAddressBrand.Mitsubishi, addr, out var parsed) || parsed is null)
                {
                    continue;
                }
                var args = new object[] { parsed.Canonical, 0 };
                var mods = new ParameterModifier(2);
                mods[1] = true;
                _comType.InvokeMember("GetDevice", BindingFlags.InvokeMethod, null, _comInstance, args, [mods], null, null);
                var val = checked((short)Math.Clamp(Convert.ToInt32(args[1]), short.MinValue, short.MaxValue));
                if (!_hmiCache.TryGetValue(regIdx, out var prev) || prev != val)
                {
                    _hmiCache[regIdx] = val;
                    outbound.Add(new HmiRegDeltaEntry(regIdx, val));
                }
            }
        }
        catch (Exception ex)
        {
            var errText = SidecarDetailFormatter.FormatException(ex);
            Console.Error.WriteLine($"[mx86] sta_hmi_delta_error: {errText}");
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

    private void CloseCom()
    {
        if (_comInstance is not null && _comType is not null)
        {
            try
            {
                _comType.InvokeMember("Close", BindingFlags.InvokeMethod, null, _comInstance, null);
            }
            catch { /* ignore */ }
        }
        _comInstance = null;
        _comType = null;
    }

    public void Dispose()
    {
        CloseCom();
    }
}
