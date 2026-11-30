using PlcSidecar.Protocol;
using Xunit;

namespace PlcSidecar.Protocol.Tests;

public sealed class SidecarProtocolTests
{
    [Fact]
    public void IoCycleFrame_RoundTrip_MatchesExact169ByteLittleEndianLayout()
    {
        var bits = new byte[SidecarProtocolConstants.BitPayloadBytes];
        bits[0] = 0b1010_0101;
        bits[31] = 0x7F;

        var analogs = new short[SidecarProtocolConstants.AnalogChannelCount];
        analogs[0] = 27648;
        analogs[1] = -4000;
        analogs[63] = 12345;

        var frame = new IoCycleFrame(SessionEpoch: 0x01020304, Tick: 42, BitPayload: bits, AnalogPayload: analogs);
        var encoded = SidecarFrameCodec.EncodeIoCycle(frame);

        Assert.Equal(169, encoded.Length);
        Assert.Equal(0x01, encoded[0]);
        // Little-Endian SessionEpoch 0x01020304
        Assert.Equal(0x04, encoded[1]);
        Assert.Equal(0x03, encoded[2]);
        Assert.Equal(0x02, encoded[3]);
        Assert.Equal(0x01, encoded[4]);
        // Little-Endian Tick 42
        Assert.Equal(42, encoded[5]);
        Assert.Equal(0b1010_0101, encoded[9]);
        Assert.Equal(0x7F, encoded[40]);

        var decoded = SidecarFrameCodec.DecodeIoCycle(encoded);
        Assert.Equal(frame.SessionEpoch, decoded.SessionEpoch);
        Assert.Equal(frame.Tick, decoded.Tick);
        Assert.Equal(frame.BitPayload, decoded.BitPayload);
        Assert.Equal(frame.AnalogPayload, decoded.AnalogPayload);
    }

    [Fact]
    public void HmiRegDeltaFrame_RoundTrip_PreservesEntriesAndRejectsOutOfRangeIndex()
    {
        var frame = new HmiRegDeltaFrame(
            SessionEpoch: 7,
            Entries:
            [
                new HmiRegDeltaEntry(0, 5000),
                new HmiRegDeltaEntry(20, -120),
                new HmiRegDeltaEntry(287, 32767),
            ]);

        var encoded = SidecarFrameCodec.EncodeHmiRegDelta(frame);
        Assert.Equal(7 + 3 * 4, encoded.Length);
        Assert.Equal(0x02, encoded[0]);

        var decoded = SidecarFrameCodec.DecodeHmiRegDelta(encoded);
        Assert.Equal(7u, decoded.SessionEpoch);
        Assert.Equal(3, decoded.Entries.Count);
        Assert.Equal(new HmiRegDeltaEntry(20, -120), decoded.Entries[1]);

        var invalidFrame = new HmiRegDeltaFrame(7, [new HmiRegDeltaEntry(288, 1)]);
        Assert.Throws<ArgumentOutOfRangeException>(() => SidecarFrameCodec.EncodeHmiRegDelta(invalidFrame));
    }

    [Fact]
    public void SessionTokenAuth_ValidatesFormatAndConstantTimeComparison()
    {
        var validToken = new string('a', 64);
        var upperValid = new string('A', 64);
        var wrongToken = new string('b', 64);

        Assert.True(SessionTokenAuth.IsValidHexFormat(validToken));
        Assert.False(SessionTokenAuth.IsValidHexFormat("too-short"));
        Assert.False(SessionTokenAuth.IsValidHexFormat(new string('g', 64)));

        Assert.True(SessionTokenAuth.ConstantTimeEquals(validToken, upperValid));
        Assert.False(SessionTokenAuth.ConstantTimeEquals(validToken, wrongToken));
        Assert.False(SessionTokenAuth.ConstantTimeEquals(validToken, null));
    }

    [Fact]
    public void LoopbackMockPlcAdapter_EnforcesStatesEpochFencingAndHmiSync()
    {
        var adapter = new LoopbackMockPlcAdapter();
        Assert.Equal(PlcConnectionState.Configured, adapter.State);

        adapter.ConfigureSession(sessionEpoch: 3, cpuRunning: false);
        Assert.Equal(PlcConnectionState.BridgeReady, adapter.State);

        var di = new byte[SidecarProtocolConstants.BitPayloadBytes];
        di[0] = 0x05;
        var ai = new short[SidecarProtocolConstants.AnalogChannelCount];
        ai[0] = 1000;

        // While CPU is STOP (BridgeReady), outputs remain safely zeroed
        var stopReply = adapter.HandleBinaryFrame(SidecarFrameCodec.EncodeIoCycle(new IoCycleFrame(3, 1, di, ai)));
        Assert.NotNull(stopReply);
        var decodedStop = SidecarFrameCodec.DecodeIoCycle(stopReply!);
        Assert.Equal(0, decodedStop.BitPayload[0]);
        Assert.Equal(0, decodedStop.AnalogPayload[0]);

        // Switch CPU to RUN -> PlcRunSynced
        adapter.SetCpuRunning(true);
        Assert.Equal(PlcConnectionState.PlcRunSynced, adapter.State);

        // Stale epoch 2 is dropped (returns null)
        var staleReply = adapter.HandleBinaryFrame(SidecarFrameCodec.EncodeIoCycle(new IoCycleFrame(2, 2, di, ai)));
        Assert.Null(staleReply);

        // Current epoch 3 echoes DI->DO and AI->AO
        var runReply = adapter.HandleBinaryFrame(SidecarFrameCodec.EncodeIoCycle(new IoCycleFrame(3, 2, di, ai)));
        Assert.NotNull(runReply);
        var decodedRun = SidecarFrameCodec.DecodeIoCycle(runReply!);
        Assert.Equal(0x05, decodedRun.BitPayload[0]);
        Assert.Equal(1000, decodedRun.AnalogPayload[0]);

        // HMI register delta roundtrip
        var hmiReq = SidecarFrameCodec.EncodeHmiRegDelta(
            new HmiRegDeltaFrame(3, [new HmiRegDeltaEntry(12, 450)]));
        var hmiReply = adapter.HandleBinaryFrame(hmiReq);
        Assert.NotNull(hmiReply);
        Assert.Equal(450, adapter.ReadHmiRegister(12));

        // Disconnect freezes state
        adapter.FreezeOnDisconnect();
        Assert.Equal(PlcConnectionState.DisconnectedFrozen, adapter.State);
    }

    [Fact]
    public void HardwareIsolationGuard_BlocksAllExternalDriversInTestMode()
    {
        Assert.Throws<InvalidOperationException>(() =>
            HardwareIsolationGuard.EnsureHardwareAllowed(true, PlcDriverKind.SiemensS7Tcp));
        Assert.Throws<InvalidOperationException>(() =>
            HardwareIsolationGuard.EnsureHardwareAllowed(true, PlcDriverKind.SiemensPlcSim));
        Assert.Throws<InvalidOperationException>(() =>
            HardwareIsolationGuard.EnsureHardwareAllowed(true, PlcDriverKind.MitsubishiGxSim2));
        Assert.Throws<InvalidOperationException>(() =>
            HardwareIsolationGuard.EnsureHardwareAllowed(true, PlcDriverKind.MitsubishiMcTcp));

        // Built-in soft PLC is allowed in test mode
        HardwareIsolationGuard.EnsureHardwareAllowed(true, PlcDriverKind.BuiltinIec);
    }
}
