namespace PlcSidecar.Protocol;

public interface IPlcBridgeDriver
{
    PlcConnectionState State { get; }
    uint SessionEpoch { get; }
    void ConfigureSession(uint sessionEpoch, bool cpuRunning);
    SidecarConnectionEvent ApplyHandshake(SidecarHandshakeConfig config);
    byte[]? HandleBinaryFrame(ReadOnlySpan<byte> frameBytes);
    SidecarConnectionEvent? DequeuePendingStateEvent() => null;
    void RequestAbortEpoch(uint sessionEpoch) { }
    bool IsEpochAborted(uint sessionEpoch) => false;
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

    bool TryReadDiscreteInput(int address, out bool value)
    {
        value = false;
        return false;
    }

    bool TryReadInputRegister(int address, out short value)
    {
        value = 0;
        return false;
    }

    bool[] ReadCoilsBlock(int startAddress, int count)
    {
        var result = new bool[count];
        for (var i = 0; i < count; i++)
        {
            if (!TryReadCoil(startAddress + i, out result[i]))
            {
                throw new IOException($"modbus_read_coil_failed:{startAddress + i}");
            }
        }
        return result;
    }

    bool[] ReadDiscreteInputsBlock(int startAddress, int count)
    {
        var result = new bool[count];
        for (var i = 0; i < count; i++)
        {
            if (!TryReadDiscreteInput(startAddress + i, out result[i]))
            {
                throw new IOException($"modbus_read_discrete_failed:{startAddress + i}");
            }
        }
        return result;
    }

    short[] ReadHoldingRegistersBlock(int startAddress, int count)
    {
        var result = new short[count];
        for (var i = 0; i < count; i++)
        {
            if (!TryReadHoldingRegister(startAddress + i, out result[i]))
            {
                throw new IOException($"modbus_read_hr_failed:{startAddress + i}");
            }
        }
        return result;
    }

    short[] ReadInputRegistersBlock(int startAddress, int count)
    {
        var result = new short[count];
        for (var i = 0; i < count; i++)
        {
            if (!TryReadInputRegister(startAddress + i, out result[i]))
            {
                throw new IOException($"modbus_read_ir_failed:{startAddress + i}");
            }
        }
        return result;
    }
}

/// <summary>
/// Executes strictly mapping-scoped Modbus TCP I/O synchronization. Never writes or reads
/// coils/registers that are not explicitly declared in `mappings`.
/// Supports both legacy Mitsubishi-mapped Modbus TCP and first-class Generic Modbus TCP
/// (`C/DI/HR/IR` with coalesced block reads and write-on-change DI/AI optimization).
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
        return TryProbeConnection(
            transport,
            PlcAddressBrand.Mitsubishi,
            zeroBased: true,
            mappings,
            hmiBindings);
    }

    public static bool TryProbeConnection(
        IModbusIoTransport transport,
        PlcAddressBrand brand,
        bool zeroBased,
        IReadOnlyList<SidecarIoMappingRule>? mappings,
        IReadOnlyList<SidecarHmiBindingRule>? hmiBindings = null)
    {
        if (mappings is not null)
        {
            foreach (var rule in mappings)
            {
                if (TryResolveRuleTarget(brand, rule.PlcAddress, zeroBased, out var regKind, out var wireAddr))
                {
                    return ProbeSingle(transport, regKind, wireAddr);
                }
            }
        }

        if (hmiBindings is not null)
        {
            foreach (var hmi in hmiBindings)
            {
                if (TryResolveRuleTarget(brand, hmi.PlcAddress, zeroBased, out var regKind, out var wireAddr))
                {
                    return ProbeSingle(transport, regKind, wireAddr);
                }
            }
        }

        // Generic Modbus fallback when connected before mappings are configured: strictly read-only probe
        if (brand == PlcAddressBrand.Modbus)
        {
            var baseAddr = zeroBased ? 0 : 1;
            return transport.TryReadHoldingRegister(baseAddr, out _) ||
                   transport.TryReadCoil(baseAddr, out _);
        }

        return false;
    }

    /// <summary>
    /// Reads an optional user-configured Modbus RUN status bit/register (`C`/`DI`/`HR`/`IR`).
    /// Returns `(CommOk, IsRunning)` so communication drops are never confused with CPU STOP.
    /// </summary>
    public static (bool CommOk, bool IsRunning) TryReadRunStatus(
        IModbusIoTransport transport,
        string runAddress,
        bool zeroBased)
    {
        if (!TryResolveRuleTarget(PlcAddressBrand.Modbus, runAddress, zeroBased, out var regKind, out var wireAddr))
        {
            return (false, false);
        }

        return regKind switch
        {
            ModbusRegisterKind.Coil => transport.TryReadCoil(wireAddr, out var cVal) ? (true, cVal) : (false, false),
            ModbusRegisterKind.DiscreteInput => transport.TryReadDiscreteInput(wireAddr, out var dVal) ? (true, dVal) : (false, false),
            ModbusRegisterKind.HoldingRegister => transport.TryReadHoldingRegister(wireAddr, out var hVal) ? (true, hVal != 0) : (false, false),
            ModbusRegisterKind.InputRegister => transport.TryReadInputRegister(wireAddr, out var iVal) ? (true, iVal != 0) : (false, false),
            _ => (false, false),
        };
    }

    private static bool ProbeSingle(IModbusIoTransport transport, ModbusRegisterKind kind, int wireAddr) => kind switch
    {
        ModbusRegisterKind.Coil => transport.TryReadCoil(wireAddr, out _),
        ModbusRegisterKind.DiscreteInput => transport.TryReadDiscreteInput(wireAddr, out _),
        ModbusRegisterKind.HoldingRegister => transport.TryReadHoldingRegister(wireAddr, out _),
        ModbusRegisterKind.InputRegister => transport.TryReadInputRegister(wireAddr, out _),
        _ => false,
    };

    private static bool TryResolveRuleTarget(
        PlcAddressBrand brand,
        string rawAddress,
        bool zeroBased,
        out ModbusRegisterKind kind,
        out int wireAddress)
    {
        kind = ModbusRegisterKind.Coil;
        wireAddress = -1;

        if (!SidecarPlcAddressParser.TryParse(brand, rawAddress, out var parsed) || parsed is null)
        {
            return false;
        }

        if (brand == PlcAddressBrand.Modbus)
        {
            return SidecarPlcAddressParser.TryResolveGenericModbusAddress(parsed, zeroBased, out kind, out wireAddress);
        }

        if (SidecarPlcAddressParser.TryResolveModbusAddress(parsed, out var isCoil, out var modbusOffset))
        {
            kind = isCoil ? ModbusRegisterKind.Coil : ModbusRegisterKind.HoldingRegister;
            wireAddress = modbusOffset;
            return true;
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
        SyncCoalesced(
            transport,
            PlcAddressBrand.Mitsubishi,
            zeroBased: true,
            incoming,
            mappings,
            doBits,
            aoValues,
            writeCache: null);
    }

    /// <summary>
    /// Executes batch-coalesced Modbus TCP I/O synchronization for either Generic Modbus TCP
    /// (`C/DI/HR/IR`) or legacy Mitsubishi-on-Modbus mappings:
    /// - Writes DI/AI strictly for mapped writable targets (never writes PLC physical Y coils or read-only DI/IR),
    ///   using optional `WriteOnChangeCache` to skip redundant writes on steady cycles.
    /// - Coalesces DO/AO reads into contiguous block requests (`ReadCoilsBlock`/`ReadHoldingRegistersBlock`/etc.).
    /// </summary>
    public static (int WriteCount, int ReadSpanCount) SyncCoalesced(
        IModbusIoTransport transport,
        PlcAddressBrand brand,
        bool zeroBased,
        IoCycleFrame incoming,
        IReadOnlyList<SidecarIoMappingRule>? mappings,
        byte[] doBits,
        short[] aoValues,
        WriteOnChangeCache? writeCache = null,
        bool allowForceRefresh = true,
        Func<bool>? isAborted = null)
    {
        if (mappings is null || mappings.Count == 0)
        {
            return (0, 0);
        }

        var forceWrite = writeCache?.BeginCycleForceRefresh(allowForceRefresh) ?? true;
        var writeCount = 0;
        var readSpanCount = 0;
        var doReadTargets = new List<(ModbusRegisterKind Kind, int WireAddr, int Slot)>();
        var aoReadTargets = new List<(ModbusRegisterKind Kind, int WireAddr, int Slot)>();

        foreach (var rule in mappings)
        {
            if (isAborted?.Invoke() == true)
            {
                return (writeCount, readSpanCount);
            }
            if (!SidecarPlcAddressParser.TryParse(brand, rule.PlcAddress, out var parsed) || parsed is null)
            {
                continue;
            }

            if (!TryResolveRuleTarget(brand, rule.PlcAddress, zeroBased, out var regKind, out var wireAddr))
            {
                continue;
            }

            var kind = rule.Kind.Trim().ToUpperInvariant();
            if (kind == "DI" && regKind == ModbusRegisterKind.Coil &&
                SidecarPlcAddressParser.TryResolveRuleBitSlot(rule, parsed, out var diSlot))
            {
                // Never write to PLC physical output Y coils even if misconfigured as DI
                if (brand == PlcAddressBrand.Mitsubishi && parsed.Area == "Y") continue;
                var val = SidecarPlcAddressParser.GetBit(incoming.BitPayload, diSlot);
                if (writeCache is null || writeCache.ShouldWriteBit($"C:{wireAddr}", val, forceWrite))
                {
                    if (isAborted?.Invoke() == true) return (writeCount, readSpanCount);
                    transport.WriteCoil(wireAddr, val);
                    writeCount += 1;
                }
            }
            else if (kind == "DO" &&
                (regKind is ModbusRegisterKind.Coil or ModbusRegisterKind.DiscreteInput) &&
                SidecarPlcAddressParser.TryResolveRuleBitSlot(rule, parsed, out var doSlot))
            {
                doReadTargets.Add((regKind, wireAddr, doSlot));
            }
            else if (kind == "AI" && regKind == ModbusRegisterKind.HoldingRegister &&
                SidecarPlcAddressParser.TryResolveRuleAnalogSlot(rule, parsed, out var aiSlot))
            {
                var val = incoming.AnalogPayload[aiSlot];
                if (writeCache is null || writeCache.ShouldWriteWord($"HR:{wireAddr}", val, forceWrite))
                {
                    if (isAborted?.Invoke() == true) return (writeCount, readSpanCount);
                    transport.WriteHoldingRegister(wireAddr, val);
                    writeCount += 1;
                }
            }
            else if (kind == "AO" &&
                (regKind is ModbusRegisterKind.HoldingRegister or ModbusRegisterKind.InputRegister) &&
                SidecarPlcAddressParser.TryResolveRuleAnalogSlot(rule, parsed, out var aoSlot))
            {
                aoReadTargets.Add((regKind, wireAddr, aoSlot));
            }
        }

        if (doReadTargets.Count > 0)
        {
            var bitSpans = BatchIoPlanner.CoalesceModbusReadSpans(
                doReadTargets.Select(t => (t.Kind, t.WireAddr)));
            foreach (var span in bitSpans)
            {
                if (isAborted?.Invoke() == true) return (writeCount, readSpanCount);
                var targetsInSpan = doReadTargets
                    .Where(t => t.Kind == span.Kind &&
                        t.WireAddr >= span.StartAddress &&
                        t.WireAddr < span.StartAddress + span.Count)
                    .ToList();
                try
                {
                    var block = span.Kind == ModbusRegisterKind.DiscreteInput
                        ? transport.ReadDiscreteInputsBlock(span.StartAddress, span.Count)
                        : transport.ReadCoilsBlock(span.StartAddress, span.Count);
                    readSpanCount += 1;
                    foreach (var target in targetsInSpan)
                    {
                        var offset = target.WireAddr - span.StartAddress;
                        if (offset >= 0 && offset < block.Length)
                        {
                            SidecarPlcAddressParser.SetBit(doBits, target.Slot, block[offset]);
                        }
                    }
                }
                catch (IOException ex) when (span.Count > 1 && IsRecoverableModbusBlockAddressException(ex))
                {
                    foreach (var target in targetsInSpan)
                    {
                        if (isAborted?.Invoke() == true) return (writeCount, readSpanCount);
                        var single = span.Kind == ModbusRegisterKind.DiscreteInput
                            ? transport.ReadDiscreteInputsBlock(target.WireAddr, 1)
                            : transport.ReadCoilsBlock(target.WireAddr, 1);
                        readSpanCount += 1;
                        if (single.Length > 0)
                        {
                            SidecarPlcAddressParser.SetBit(doBits, target.Slot, single[0]);
                        }
                    }
                }
            }
        }

        if (aoReadTargets.Count > 0)
        {
            var wordSpans = BatchIoPlanner.CoalesceModbusReadSpans(
                aoReadTargets.Select(t => (t.Kind, t.WireAddr)));
            foreach (var span in wordSpans)
            {
                if (isAborted?.Invoke() == true) return (writeCount, readSpanCount);
                var targetsInSpan = aoReadTargets
                    .Where(t => t.Kind == span.Kind &&
                        t.WireAddr >= span.StartAddress &&
                        t.WireAddr < span.StartAddress + span.Count)
                    .ToList();
                try
                {
                    var block = span.Kind == ModbusRegisterKind.InputRegister
                        ? transport.ReadInputRegistersBlock(span.StartAddress, span.Count)
                        : transport.ReadHoldingRegistersBlock(span.StartAddress, span.Count);
                    readSpanCount += 1;
                    foreach (var target in targetsInSpan)
                    {
                        var offset = target.WireAddr - span.StartAddress;
                        if (offset >= 0 && offset < block.Length)
                        {
                            aoValues[target.Slot] = block[offset];
                        }
                    }
                }
                catch (IOException ex) when (span.Count > 1 && IsRecoverableModbusBlockAddressException(ex))
                {
                    foreach (var target in targetsInSpan)
                    {
                        if (isAborted?.Invoke() == true) return (writeCount, readSpanCount);
                        var single = span.Kind == ModbusRegisterKind.InputRegister
                            ? transport.ReadInputRegistersBlock(target.WireAddr, 1)
                            : transport.ReadHoldingRegistersBlock(target.WireAddr, 1);
                        readSpanCount += 1;
                        if (single.Length > 0)
                        {
                            aoValues[target.Slot] = single[0];
                        }
                    }
                }
            }
        }

        return (writeCount, readSpanCount);
    }

    private static bool IsRecoverableModbusBlockAddressException(IOException ex)
    {
        return ex.Message.Contains("IllegalDataAddress", StringComparison.OrdinalIgnoreCase) ||
            ex.Message.Contains("code=0x02", StringComparison.OrdinalIgnoreCase);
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
    }

    public bool IsEpochAborted(uint sessionEpoch) => Volatile.Read(ref _abortedEpoch) >= sessionEpoch;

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
        Volatile.Write(ref _abortedEpoch, -1);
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
        if (incoming.SessionEpoch != SessionEpoch || IsEpochAborted(incoming.SessionEpoch))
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
        if (incoming.SessionEpoch != SessionEpoch || IsEpochAborted(incoming.SessionEpoch))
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
