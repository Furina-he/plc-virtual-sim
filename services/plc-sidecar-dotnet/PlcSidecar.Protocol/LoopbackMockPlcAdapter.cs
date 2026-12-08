namespace PlcSidecar.Protocol;

public interface IPlcBridgeDriver
{
    PlcConnectionState State { get; }
    uint SessionEpoch { get; }
    void ConfigureSession(uint sessionEpoch, bool cpuRunning);
    SidecarConnectionEvent ApplyHandshake(SidecarHandshakeConfig config);
    byte[]? HandleBinaryFrame(ReadOnlySpan<byte> frameBytes);
    SidecarConnectionEvent? DequeuePendingStateEvent() => null;
    void FreezeOnDisconnect();
}

/// <summary>
/// Minimal transport interface so mapped-only Modbus TCP synchronization can be unit-tested
/// with an in-memory spy verifying zero writes to unassigned coils/registers.
/// </summary>
public interface IModbusIoTransport
{
    void WriteCoil(int address, bool value);
    bool TryReadCoil(int address, out bool value);
    void WriteHoldingRegister(int address, short value);
    bool TryReadHoldingRegister(int address, out short value);
}

/// <summary>
/// Executes strictly mapping-scoped Modbus TCP I/O synchronization. Never writes or reads
/// coils/registers that are not explicitly declared in `mappings`.
/// </summary>
public static class ModbusMappedIoSynchronizer
{
    /// <summary>
    /// Verifies live Modbus TCP link responsiveness via a strictly read-only probe against
    /// the first explicitly mapped coil/register (never writing or touching unassigned addresses).
    /// </summary>
    public static bool TryProbeConnection(
        IModbusIoTransport transport,
        IReadOnlyList<SidecarIoMappingRule>? mappings,
        IReadOnlyList<SidecarHmiBindingRule>? hmiBindings = null)
    {
        if (mappings is not null)
        {
            foreach (var rule in mappings)
            {
                if (!SidecarPlcAddressParser.TryParse(PlcAddressBrand.Mitsubishi, rule.PlcAddress, out var parsed) ||
                    parsed is null ||
                    !SidecarPlcAddressParser.TryResolveModbusAddress(parsed, out var isCoil, out var modbusOffset))
                {
                    continue;
                }
                return isCoil
                    ? transport.TryReadCoil(modbusOffset, out _)
                    : transport.TryReadHoldingRegister(modbusOffset, out _);
            }
        }

        if (hmiBindings is not null)
        {
            foreach (var hmi in hmiBindings)
            {
                if (!SidecarPlcAddressParser.TryParse(PlcAddressBrand.Mitsubishi, hmi.PlcAddress, out var parsed) ||
                    parsed is null ||
                    !SidecarPlcAddressParser.TryResolveModbusAddress(parsed, out var isCoil, out var modbusOffset))
                {
                    continue;
                }
                return isCoil
                    ? transport.TryReadCoil(modbusOffset, out _)
                    : transport.TryReadHoldingRegister(modbusOffset, out _);
            }
        }

        return false;
    }

    /// <summary>
    /// Deterministic Modbus TCP connection state evaluator (Stop / Run / Disconnect):
    /// - Probe fails or transport offline -> DisconnectedFrozen (ConnectionFailed)
    /// - Caller explicitly requested CpuRunning == false -> BridgeReady (PlcCpuStopped)
    /// - Live mapped read probe succeeded -> PlcRunSynced (Ok)
    /// </summary>
    public static (PlcConnectionState State, string Code) EvaluateSessionState(
        bool? requestedCpuRunning,
        bool probeSucceeded)
    {
        if (!probeSucceeded)
        {
            return (PlcConnectionState.DisconnectedFrozen, SidecarDiagnosticCodes.ConnectionFailed);
        }
        if (requestedCpuRunning == false)
        {
            return (PlcConnectionState.BridgeReady, SidecarDiagnosticCodes.PlcCpuStopped);
        }
        return (PlcConnectionState.PlcRunSynced, SidecarDiagnosticCodes.Ok);
    }

    public static void Sync(
        IModbusIoTransport transport,
        IoCycleFrame incoming,
        IReadOnlyList<SidecarIoMappingRule>? mappings,
        byte[] doBits,
        short[] aoValues)
    {
        if (mappings is null || mappings.Count == 0)
        {
            return;
        }

        foreach (var rule in mappings)
        {
            if (!SidecarPlcAddressParser.TryParse(PlcAddressBrand.Mitsubishi, rule.PlcAddress, out var parsed) ||
                parsed is null ||
                !SidecarPlcAddressParser.TryResolveModbusAddress(parsed, out var isCoil, out var modbusOffset))
            {
                continue;
            }

            var kind = rule.Kind.Trim().ToUpperInvariant();
            if (kind == "DI" && isCoil &&
                SidecarPlcAddressParser.TryResolveRuleBitSlot(rule, parsed, out var diSlot))
            {
                // Never write to PLC physical output Y coils even if misconfigured as DI
                if (parsed.Area == "Y") continue;
                var val = SidecarPlcAddressParser.GetBit(incoming.BitPayload, diSlot);
                transport.WriteCoil(modbusOffset, val);
            }
            else if (kind == "DO" && isCoil &&
                SidecarPlcAddressParser.TryResolveRuleBitSlot(rule, parsed, out var doSlot))
            {
                if (transport.TryReadCoil(modbusOffset, out var coilVal))
                {
                    SidecarPlcAddressParser.SetBit(doBits, doSlot, coilVal);
                }
            }
            else if (kind == "AI" && !isCoil &&
                SidecarPlcAddressParser.TryResolveRuleAnalogSlot(rule, parsed, out var aiSlot))
            {
                transport.WriteHoldingRegister(modbusOffset, incoming.AnalogPayload[aiSlot]);
            }
            else if (kind == "AO" && !isCoil &&
                SidecarPlcAddressParser.TryResolveRuleAnalogSlot(rule, parsed, out var aoSlot))
            {
                if (transport.TryReadHoldingRegister(modbusOffset, out var regVal))
                {
                    aoValues[aoSlot] = regVal;
                }
            }
        }
    }
}

/// <summary>
/// In-memory deterministic loopback adapter used for unit/integration tests and mock mode.
/// Performs zero external TCP/SLMP or COM operations.
/// </summary>
public sealed class LoopbackMockPlcAdapter : IPlcBridgeDriver
{
    private readonly short[] _hmiRegisters = new short[SidecarProtocolConstants.HmiRegisterCount];
    private readonly HashSet<ushort> _dirtyPlcHmiIndices = [];
    private Func<byte[], short[], short[], (byte[] DoBits, short[] AoValues)> _logic;
    private bool _cpuRunning;

    public PlcConnectionState State { get; private set; } = PlcConnectionState.Configured;
    public uint SessionEpoch { get; private set; }

    public LoopbackMockPlcAdapter(
        Func<byte[], short[], short[], (byte[] DoBits, short[] AoValues)>? logic = null)
    {
        _logic = logic ?? DefaultEchoLogic;
    }

    private static (byte[] DoBits, short[] AoValues) DefaultEchoLogic(byte[] di, short[] ai, short[] _)
    {
        return ((byte[])di.Clone(), (short[])ai.Clone());
    }

    public SidecarConnectionEvent ApplyMockControl(SidecarMockControlCommand command)
    {
        if (command.CpuRunning.HasValue)
        {
            SetCpuRunning(command.CpuRunning.Value);
        }

        if (command.HmiWrites is not null)
        {
            foreach (var entry in command.HmiWrites)
            {
                if (entry.RegIndex < SidecarProtocolConstants.HmiRegisterCount)
                {
                    WriteHmiRegisterFromPlc(entry.RegIndex, entry.Value);
                }
            }
        }

        if (string.Equals(command.MockPreset, "vfd_drive", StringComparison.OrdinalIgnoreCase))
        {
            _logic = RunMockVfdDriveLogic;
        }
        else if (string.Equals(command.MockPreset, "echo", StringComparison.OrdinalIgnoreCase))
        {
            _logic = DefaultEchoLogic;
        }

        return new SidecarConnectionEvent(
            SessionEpoch,
            State,
            _cpuRunning ? SidecarDiagnosticCodes.Ok : SidecarDiagnosticCodes.PlcCpuStopped);
    }

    private (byte[] DoBits, short[] AoValues) RunMockVfdDriveLogic(byte[] di, short[] _, short[] hmi)
    {
        var doBits = new byte[SidecarProtocolConstants.BitPayloadBytes];
        var aoValues = new short[SidecarProtocolConstants.AnalogChannelCount];

        var estop = (di[0] & 0x01) != 0;
        var fwd = hmi[0] != 0 && !estop;
        var rev = hmi[1] != 0 && !fwd && !estop;
        var stop = hmi[2] != 0 || estop;
        var targetFreqTenthHz = Math.Clamp((int)hmi[3], 0, 500);

        if (stop || (!fwd && !rev))
        {
            SetFeedback(10, 0);
            SetFeedback(11, 0);
            SetFeedback(12, 0);
            return (doBits, aoValues);
        }

        if (fwd) doBits[0] |= 0x01; // DO0 = vfd_stf
        if (rev) doBits[0] |= 0x02; // DO1 = vfd_str
        doBits[0] |= 0x04; // DO2 = lamp_run

        var normalized = targetFreqTenthHz / 500.0;
        aoValues[0] = (short)Math.Clamp((int)Math.Round(normalized * 27_648.0), 0, 27_648);

        var rpm = (short)Math.Round((targetFreqTenthHz / 10.0) * 29.0);
        SetFeedback(10, (short)targetFreqTenthHz);
        SetFeedback(11, rpm);
        SetFeedback(12, (short)(fwd ? 1 : -1));
        return (doBits, aoValues);
    }

    private void SetFeedback(ushort regIndex, short value)
    {
        if (_hmiRegisters[regIndex] != value)
        {
            _hmiRegisters[regIndex] = value;
            _dirtyPlcHmiIndices.Add(regIndex);
        }
    }

    public void ConfigureSession(uint sessionEpoch, bool cpuRunning)
    {
        SessionEpoch = sessionEpoch;
        _cpuRunning = cpuRunning;
        State = cpuRunning ? PlcConnectionState.PlcRunSynced : PlcConnectionState.BridgeReady;
    }

    public SidecarConnectionEvent ApplyHandshake(SidecarHandshakeConfig config)
    {
        // Honest safe default: when CpuRunning is omitted, start in BridgeReady (STOP)
        // rather than falsely claiming PlcRunSynced (RUN).
        var cpuRunning = config.CpuRunning ?? false;
        ConfigureSession(config.SessionEpoch, cpuRunning);
        return new SidecarConnectionEvent(
            SessionEpoch,
            State,
            _cpuRunning ? SidecarDiagnosticCodes.Ok : SidecarDiagnosticCodes.PlcCpuStopped);
    }

    public void SetCpuRunning(bool running)
    {
        _cpuRunning = running;
        if (State is PlcConnectionState.BridgeReady or PlcConnectionState.PlcRunSynced)
        {
            State = running ? PlcConnectionState.PlcRunSynced : PlcConnectionState.BridgeReady;
        }
    }

    public short ReadHmiRegister(ushort regIndex) => _hmiRegisters[regIndex];

    public void WriteHmiRegisterFromPlc(ushort regIndex, short value)
    {
        if (regIndex >= SidecarProtocolConstants.HmiRegisterCount)
        {
            throw new ArgumentOutOfRangeException(nameof(regIndex));
        }

        _hmiRegisters[regIndex] = value;
        _dirtyPlcHmiIndices.Add(regIndex);
    }

    public byte[]? HandleBinaryFrame(ReadOnlySpan<byte> frameBytes)
    {
        if (frameBytes.IsEmpty) return null;

        return (SidecarFrameType)frameBytes[0] switch
        {
            SidecarFrameType.IoCycle => HandleIoCycle(SidecarFrameCodec.DecodeIoCycle(frameBytes)),
            SidecarFrameType.HmiRegDelta => HandleHmiDelta(SidecarFrameCodec.DecodeHmiRegDelta(frameBytes)),
            _ => null,
        };
    }

    public void FreezeOnDisconnect()
    {
        State = PlcConnectionState.DisconnectedFrozen;
    }

    private byte[]? HandleIoCycle(IoCycleFrame incoming)
    {
        if (incoming.SessionEpoch != SessionEpoch)
        {
            return null;
        }

        if (!_cpuRunning || State != PlcConnectionState.PlcRunSynced)
        {
            return SidecarFrameCodec.EncodeIoCycle(new IoCycleFrame(
                SessionEpoch,
                incoming.Tick,
                new byte[SidecarProtocolConstants.BitPayloadBytes],
                new short[SidecarProtocolConstants.AnalogChannelCount]));
        }

        var (doBits, aoValues) = _logic(incoming.BitPayload, incoming.AnalogPayload, _hmiRegisters);
        return SidecarFrameCodec.EncodeIoCycle(new IoCycleFrame(
            SessionEpoch,
            incoming.Tick,
            doBits,
            aoValues));
    }

    private byte[]? HandleHmiDelta(HmiRegDeltaFrame incoming)
    {
        if (incoming.SessionEpoch != SessionEpoch)
        {
            return null;
        }

        var merged = new SortedDictionary<ushort, short>();
        foreach (var entry in incoming.Entries)
        {
            _hmiRegisters[entry.RegIndex] = entry.Value;
            merged[entry.RegIndex] = _hmiRegisters[entry.RegIndex];
        }

        foreach (var dirtyIdx in _dirtyPlcHmiIndices)
        {
            merged[dirtyIdx] = _hmiRegisters[dirtyIdx];
        }
        _dirtyPlcHmiIndices.Clear();

        var outbound = merged.Select(kv => new HmiRegDeltaEntry(kv.Key, kv.Value)).ToList();
        return SidecarFrameCodec.EncodeHmiRegDelta(new HmiRegDeltaFrame(SessionEpoch, outbound));
    }
}
