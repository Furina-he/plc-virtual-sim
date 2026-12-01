namespace PlcSidecar.Protocol;

public interface IPlcBridgeDriver
{
    PlcConnectionState State { get; }
    uint SessionEpoch { get; }
    void ConfigureSession(uint sessionEpoch, bool cpuRunning);
    SidecarConnectionEvent ApplyHandshake(SidecarHandshakeConfig config);
    byte[]? HandleBinaryFrame(ReadOnlySpan<byte> frameBytes);
    void FreezeOnDisconnect();
}

/// <summary>
/// In-memory deterministic loopback adapter used for unit/integration tests and mock mode.
/// Performs zero external TCP/SLMP or COM operations.
/// </summary>
public sealed class LoopbackMockPlcAdapter : IPlcBridgeDriver
{
    private readonly short[] _hmiRegisters = new short[SidecarProtocolConstants.HmiRegisterCount];
    private readonly HashSet<ushort> _dirtyPlcHmiIndices = [];
    private readonly Func<byte[], short[], short[], (byte[] DoBits, short[] AoValues)> _logic;
    private bool _cpuRunning;

    public PlcConnectionState State { get; private set; } = PlcConnectionState.Configured;
    public uint SessionEpoch { get; private set; }

    public LoopbackMockPlcAdapter(
        Func<byte[], short[], short[], (byte[] DoBits, short[] AoValues)>? logic = null)
    {
        _logic = logic ?? ((di, ai, _) => ((byte[])di.Clone(), (short[])ai.Clone()));
    }

    public void ConfigureSession(uint sessionEpoch, bool cpuRunning)
    {
        SessionEpoch = sessionEpoch;
        _cpuRunning = cpuRunning;
        State = cpuRunning ? PlcConnectionState.PlcRunSynced : PlcConnectionState.BridgeReady;
    }

    public SidecarConnectionEvent ApplyHandshake(SidecarHandshakeConfig config)
    {
        ConfigureSession(config.SessionEpoch, config.CpuRunning);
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
