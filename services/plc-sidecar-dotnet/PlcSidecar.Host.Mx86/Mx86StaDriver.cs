using System.Diagnostics;
using System.Reflection;
using PlcSidecar.Protocol;

namespace PlcSidecar.Host.Mx86;

/// <summary>
/// Dedicated 32-bit (x86) STA driver isolating Mitsubishi MX Component v4 COM calls
/// (`ActUtlType.ActUtlType`). Zero proprietary Mitsubishi DLLs are referenced or bundled;
/// COM activation uses late-bound reflection strictly on the single STA worker thread.
///
/// P0/P1 real-hardware hardening:
/// - Strict COM return code (`rc != 0`) validation on every SetDevice/GetDevice call
/// - Separates COM disconnect/failure (`DisconnectedFrozen`) from CPU STOP (`BridgeReady`)
/// - Write-on-change DI/AI caching (500ms refresh) minimizing slow COM calls
/// - Resets `_hmiCache` and `_cachedRunDevice` on reconnect/scene switch.
/// </summary>
public sealed class MxComponentV4StaDriver : IPlcBridgeDriver, IDisposable
{
    private readonly bool _mockMode;
    private readonly LoopbackMockPlcAdapter _mockAdapter = new();
    private readonly Dictionary<ushort, short> _hmiCache = new();
    private readonly WriteOnChangeCache _writeCache = new(fullRefreshIntervalCycles: 25);
    private readonly Queue<SidecarConnectionEvent> _pendingStateEvents = new();

    private SidecarHandshakeConfig? _activeConfig;
    private object? _comInstance;
    private Type? _comType;
    private string? _cachedRunDevice;
    private int _cyclesSinceCpuPoll;
    private long _abortedEpoch = -1;

    public PlcConnectionState State { get; private set; } = PlcConnectionState.Configured;
    public uint SessionEpoch { get; private set; }

    public void RequestAbortEpoch(uint sessionEpoch)
    {
        // Strictly atomic flag update (zero off-STA COM calls); checked before every STA write.
        while (true)
        {
            var current = Volatile.Read(ref _abortedEpoch);
            if (current >= sessionEpoch) break;
            if (Interlocked.CompareExchange(ref _abortedEpoch, sessionEpoch, current) == current) break;
        }
        _mockAdapter.RequestAbortEpoch(sessionEpoch);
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
        CloseCom();
        SessionEpoch = config.SessionEpoch;
        Volatile.Write(ref _abortedEpoch, -1);
        _activeConfig = config;
        _hmiCache.Clear();
        _writeCache.Clear();
        _cachedRunDevice = null;

        if (!PlcDriverKindParser.TryParse(config.Driver, out var parsedDriver))
        {
            State = PlcConnectionState.Configured;
            return new SidecarConnectionEvent(
                SessionEpoch,
                State,
                SidecarDiagnosticCodes.ConnectionFailed,
                Detail: $"Unsupported driver '{config.Driver}'");
        }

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

            var (cpuRunning, commOk, pollErr) = ProbeMxCpuRunning(instance, comType);
            sw.Stop();
            if (!commOk)
            {
                CloseCom();
                State = PlcConnectionState.Configured;
                return new SidecarConnectionEvent(
                    SessionEpoch,
                    State,
                    SidecarDiagnosticCodes.ConnectionFailed,
                    Detail: $"MX Component v4 站号 #{station} 打开后无法读取 SM400/M8000（{pollErr ?? "mx86_status_failed"}）",
                    FailureStage: SidecarConnectionStages.CpuStatusPoll,
                    RawError: pollErr ?? "mx86_cpu_probe_failed",
                    HandshakeDurationMs: Math.Round(sw.Elapsed.TotalMilliseconds, 1));
            }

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
        if (incoming.SessionEpoch != SessionEpoch ||
            IsEpochAborted(incoming.SessionEpoch) ||
            State == PlcConnectionState.DisconnectedFrozen)
        {
            return null;
        }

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
                var (running, commOk, pollErr) = ProbeMxCpuRunning(_comInstance, _comType);
                if (!commOk)
                {
                    var reason = pollErr ?? "mx86_cpu_poll_failed";
                    TransitionLiveState(
                        PlcConnectionState.DisconnectedFrozen,
                        SidecarDiagnosticCodes.ConnectionFailed,
                        detail: reason,
                        failureStage: SidecarConnectionStages.CpuStatusPoll,
                        rawError: reason);
                    FreezeOnDisconnect();
                    return null;
                }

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
            var forceRefresh = _writeCache.BeginCycleForceRefresh(allowForceRefresh: !shouldPollCpu);
            try
            {
                foreach (var rule in mappings)
                {
                    if (IsEpochAborted(incoming.SessionEpoch)) return null;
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
                        if (_writeCache.ShouldWriteBit(parsed.Canonical, bitVal, forceRefresh))
                        {
                            var rc = Convert.ToInt32(
                                _comType.InvokeMember("SetDevice", BindingFlags.InvokeMethod, null, _comInstance, [parsed.Canonical, bitVal ? 1 : 0]) ?? -1);
                            if (rc != 0)
                            {
                                throw new IOException($"mx86_set_device_failed({parsed.Canonical}):0x{rc:X8}");
                            }
                        }
                    }
                    else if (kind == "DO" && parsed.IsBit &&
                        SidecarPlcAddressParser.TryResolveRuleBitSlot(rule, parsed, out var doSlot))
                    {
                        var args = new object[] { parsed.Canonical, 0 };
                        var mods = new ParameterModifier(2);
                        mods[1] = true;
                        var rc = Convert.ToInt32(
                            _comType.InvokeMember("GetDevice", BindingFlags.InvokeMethod, null, _comInstance, args, [mods], null, null) ?? -1);
                        if (rc != 0)
                        {
                            throw new IOException($"mx86_get_device_failed({parsed.Canonical}):0x{rc:X8}");
                        }
                        SidecarPlcAddressParser.SetBit(doBits, doSlot, Convert.ToInt32(args[1]) != 0);
                    }
                    else if (kind == "AI" && !parsed.IsBit &&
                        SidecarPlcAddressParser.TryResolveRuleAnalogSlot(rule, parsed, out var aiSlot))
                    {
                        var val = incoming.AnalogPayload[aiSlot];
                        if (_writeCache.ShouldWriteWord(parsed.Canonical, val, forceRefresh))
                        {
                            var rc = Convert.ToInt32(
                                _comType.InvokeMember(
                                    "SetDevice",
                                    BindingFlags.InvokeMethod,
                                    null,
                                    _comInstance,
                                    [parsed.Canonical, (int)val]) ?? -1);
                            if (rc != 0)
                            {
                                throw new IOException($"mx86_set_device_failed({parsed.Canonical}):0x{rc:X8}");
                            }
                        }
                    }
                    else if (kind == "AO" && !parsed.IsBit &&
                        SidecarPlcAddressParser.TryResolveRuleAnalogSlot(rule, parsed, out var aoSlot))
                    {
                        var args = new object[] { parsed.Canonical, 0 };
                        var mods = new ParameterModifier(2);
                        mods[1] = true;
                        var rc = Convert.ToInt32(
                            _comType.InvokeMember("GetDevice", BindingFlags.InvokeMethod, null, _comInstance, args, [mods], null, null) ?? -1);
                        if (rc != 0)
                        {
                            throw new IOException($"mx86_get_device_failed({parsed.Canonical}):0x{rc:X8}");
                        }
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

    private (bool IsRunning, bool CommOk, string? ErrorText) ProbeMxCpuRunning(object comObj, Type comType)
    {
        var candidates = _cachedRunDevice is not null
            ? new[] { _cachedRunDevice }
            : new[] { "SM400", "M8000" };

        string? lastErr = null;
        foreach (var dev in candidates)
        {
            try
            {
                var args = new object[] { dev, 0 };
                var mods = new ParameterModifier(2);
                mods[1] = true;
                var rc = Convert.ToInt32(
                    comType.InvokeMember("GetDevice", BindingFlags.InvokeMethod, null, comObj, args, [mods], null, null) ?? -1);
                if (rc == 0)
                {
                    _cachedRunDevice ??= dev;
                    return (Convert.ToInt32(args[1]) != 0, true, null);
                }
                lastErr = $"mx86_get_device_error({dev}):0x{rc:X8}";
            }
            catch (Exception ex)
            {
                lastErr = SidecarDetailFormatter.FormatException(ex);
            }
        }
        return (false, false, lastErr ?? "mx86_cpu_probe_failed");
    }

    private byte[]? HandleStaHmiDelta(HmiRegDeltaFrame incoming)
    {
        if (incoming.SessionEpoch != SessionEpoch ||
            IsEpochAborted(incoming.SessionEpoch) ||
            State == PlcConnectionState.DisconnectedFrozen ||
            _comInstance is null ||
            _comType is null)
        {
            return null;
        }

        var outbound = new List<HmiRegDeltaEntry>();
        var rawBindings = _activeConfig?.HmiBindings;
        if (rawBindings is null || rawBindings.Count == 0)
        {
            return SidecarFrameCodec.EncodeHmiRegDelta(new HmiRegDeltaFrame(SessionEpoch, outbound));
        }

        var bindings = new Dictionary<ushort, string>(rawBindings.Count);
        foreach (var b in rawBindings)
        {
            bindings[b.RegIndex] = b.PlcAddress;
        }

        try
        {
            foreach (var entry in incoming.Entries)
            {
                if (IsEpochAborted(incoming.SessionEpoch)) return null;
                _hmiCache[entry.RegIndex] = entry.Value;
                if (bindings.TryGetValue(entry.RegIndex, out var addr) &&
                    SidecarPlcAddressParser.TryParse(PlcAddressBrand.Mitsubishi, addr, out var parsed) &&
                    parsed is not null)
                {
                    var payload = parsed.IsBit ? (entry.Value != 0 ? 1 : 0) : (int)entry.Value;
                    var rc = Convert.ToInt32(
                        _comType.InvokeMember("SetDevice", BindingFlags.InvokeMethod, null, _comInstance, [parsed.Canonical, payload]) ?? -1);
                    if (rc != 0)
                    {
                        throw new IOException($"mx86_hmi_write_failed({parsed.Canonical}):0x{rc:X8}");
                    }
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
                var rc = Convert.ToInt32(
                    _comType.InvokeMember("GetDevice", BindingFlags.InvokeMethod, null, _comInstance, args, [mods], null, null) ?? -1);
                if (rc != 0)
                {
                    throw new IOException($"mx86_hmi_read_failed({parsed.Canonical}):0x{rc:X8}");
                }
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
        _hmiCache.Clear();
        _writeCache.Clear();
        _cachedRunDevice = null;
    }

    public void Dispose()
    {
        CloseCom();
    }
}
