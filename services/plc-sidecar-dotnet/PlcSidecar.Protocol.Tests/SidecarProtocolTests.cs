using System.Buffers.Binary;
using System.Net;
using System.Net.Sockets;
using System.Net.WebSockets;
using System.Text.Json;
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
        Assert.Equal(0x04, encoded[1]);
        Assert.Equal(0x03, encoded[2]);
        Assert.Equal(0x02, encoded[3]);
        Assert.Equal(0x01, encoded[4]);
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
    public void LoopbackMockPlcAdapter_EnforcesStatesDynamicEpochHandshakeAndBidirectionalHmiSync()
    {
        var adapter = new LoopbackMockPlcAdapter();
        Assert.Equal(PlcConnectionState.Configured, adapter.State);

        var handshakeStop = adapter.ApplyHandshake(new SidecarHandshakeConfig(
            Driver: "SIEMENS_PLCSIM",
            SessionEpoch: 3,
            CpuRunning: false));
        Assert.Equal(PlcConnectionState.BridgeReady, handshakeStop.State);
        Assert.Equal(SidecarDiagnosticCodes.PlcCpuStopped, handshakeStop.Code);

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

        // Dynamic handshake switches epoch to 9 and CPU to RUN -> PlcRunSynced
        var handshakeRun = adapter.ApplyHandshake(new SidecarHandshakeConfig(
            Driver: "SIEMENS_PLCSIM",
            SessionEpoch: 9,
            CpuRunning: true));
        Assert.Equal(PlcConnectionState.PlcRunSynced, handshakeRun.State);
        Assert.Equal(9u, adapter.SessionEpoch);

        // Stale epoch 3 is dropped (returns null)
        var staleReply = adapter.HandleBinaryFrame(SidecarFrameCodec.EncodeIoCycle(new IoCycleFrame(3, 2, di, ai)));
        Assert.Null(staleReply);

        // Current epoch 9 echoes DI->DO and AI->AO
        var runReply = adapter.HandleBinaryFrame(SidecarFrameCodec.EncodeIoCycle(new IoCycleFrame(9, 2, di, ai)));
        Assert.NotNull(runReply);
        var decodedRun = SidecarFrameCodec.DecodeIoCycle(runReply!);
        Assert.Equal(0x05, decodedRun.BitPayload[0]);
        Assert.Equal(1000, decodedRun.AnalogPayload[0]);

        // HMI -> PLC write
        var hmiReq = SidecarFrameCodec.EncodeHmiRegDelta(
            new HmiRegDeltaFrame(9, [new HmiRegDeltaEntry(12, 450)]));
        var hmiReply = adapter.HandleBinaryFrame(hmiReq);
        Assert.NotNull(hmiReply);
        Assert.Equal(450, adapter.ReadHmiRegister(12));

        // PLC -> HMI feedback write delivered on next HMI delta poll
        adapter.WriteHmiRegisterFromPlc(25, 1450);
        var plcDeltaReply = adapter.HandleBinaryFrame(
            SidecarFrameCodec.EncodeHmiRegDelta(new HmiRegDeltaFrame(9, [])));
        Assert.NotNull(plcDeltaReply);
        var decodedDelta = SidecarFrameCodec.DecodeHmiRegDelta(plcDeltaReply!);
        Assert.Single(decodedDelta.Entries);
        Assert.Equal(new HmiRegDeltaEntry(25, 1450), decodedDelta.Entries[0]);

        // Disconnect freezes state
        adapter.FreezeOnDisconnect();
        Assert.Equal(PlcConnectionState.DisconnectedFrozen, adapter.State);
    }

    [Fact]
    public async Task SidecarWebSocketFraming_ReassemblesFragmentedIoCycleFrameAcrossMultipleChunks()
    {
        var fullBytes = SidecarFrameCodec.EncodeIoCycle(new IoCycleFrame(
            SessionEpoch: 11,
            Tick: 77,
            BitPayload: new byte[SidecarProtocolConstants.BitPayloadBytes],
            AnalogPayload: new short[SidecarProtocolConstants.AnalogChannelCount]));

        var fragments = new[]
        {
            (fullBytes[..50], false),
            (fullBytes[50..120], false),
            (fullBytes[120..], true),
        };
        using var fakeWs = new FragmentedTestWebSocket(fragments);

        var msg = await SidecarWebSocketFraming.ReceiveFullMessageAsync(fakeWs);
        Assert.Equal(WebSocketMessageType.Binary, msg.MessageType);
        Assert.Equal(169, msg.Payload.Length);

        var decoded = SidecarFrameCodec.DecodeIoCycle(msg.Payload);
        Assert.Equal(11u, decoded.SessionEpoch);
        Assert.Equal(77u, decoded.Tick);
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
        Assert.Throws<InvalidOperationException>(() =>
            HardwareIsolationGuard.EnsureHardwareAllowed(true, PlcDriverKind.GenericModbusTcp));

        HardwareIsolationGuard.EnsureHardwareAllowed(true, PlcDriverKind.BuiltinIec);
        Assert.True(HardwareIsolationGuard.IsTestOrMockEnvironment(["--mock"]));
    }

    [Fact]
    public void SidecarPlcAddressParser_ValidatesSiemensAndMitsubishiOctalAddressing()
    {
        Assert.True(SidecarPlcAddressParser.TryParse(PlcAddressBrand.Siemens, "%Q2.5", out var q25));
        Assert.NotNull(q25);
        Assert.Equal("Q2.5", q25!.Canonical);
        Assert.Equal(21, q25.FlatBitSlot);

        Assert.False(SidecarPlcAddressParser.TryParse(PlcAddressBrand.Siemens, "I0.8", out _));
        Assert.True(SidecarPlcAddressParser.TryParse(PlcAddressBrand.Siemens, "IW96", out var iw96));
        Assert.Equal("IW96", iw96!.Canonical);
        Assert.False(iw96.IsBit);

        Assert.True(SidecarPlcAddressParser.TryParse(PlcAddressBrand.Mitsubishi, "X010", out var x010));
        Assert.Equal("X010", x010!.Canonical);
        Assert.Equal(8, x010.FlatBitSlot);

        Assert.False(SidecarPlcAddressParser.TryParse(PlcAddressBrand.Mitsubishi, "X008", out _));
        Assert.False(SidecarPlcAddressParser.TryParse(PlcAddressBrand.Mitsubishi, "Y019", out _));
        Assert.True(SidecarPlcAddressParser.TryParse(PlcAddressBrand.Mitsubishi, "D100", out var d100));
        Assert.Equal(100, d100!.ByteOrIndex);
    }

    [Fact]
    public void LoopbackMockPlcAdapter_VfdDrivePreset_DrivesAoAndHmiFeedbackConsistently()
    {
        var adapter = new LoopbackMockPlcAdapter();
        adapter.ApplyHandshake(new SidecarHandshakeConfig("SIEMENS_PLCSIM", SessionEpoch: 4, CpuRunning: true));
        adapter.ApplyMockControl(new SidecarMockControlCommand("mock_control", MockPreset: "vfd_drive"));

        // HMI commands FWD=1 (reg 0) and target freq = 35.0 Hz (350 in reg 3)
        var hmiFrame = SidecarFrameCodec.EncodeHmiRegDelta(new HmiRegDeltaFrame(
            SessionEpoch: 4,
            Entries:
            [
                new HmiRegDeltaEntry(0, 1),
                new HmiRegDeltaEntry(3, 350),
            ]));
        Assert.NotNull(adapter.HandleBinaryFrame(hmiFrame));

        var ioReply = adapter.HandleBinaryFrame(SidecarFrameCodec.EncodeIoCycle(new IoCycleFrame(
            SessionEpoch: 4,
            Tick: 10,
            BitPayload: new byte[SidecarProtocolConstants.BitPayloadBytes],
            AnalogPayload: new short[SidecarProtocolConstants.AnalogChannelCount])));
        Assert.NotNull(ioReply);
        var decodedIo = SidecarFrameCodec.DecodeIoCycle(ioReply!);
        Assert.Equal(0x05, decodedIo.BitPayload[0]); // DO0=STF, DO2=RUN lamp
        Assert.InRange(decodedIo.AnalogPayload[0], 19300, 19400); // 35/50 * 27648 = 19354

        // Next HMI poll receives PLC-written actual freq (350), rpm (1015), dir (+1)
        var feedbackBytes = adapter.HandleBinaryFrame(
            SidecarFrameCodec.EncodeHmiRegDelta(new HmiRegDeltaFrame(4, [])));
        Assert.NotNull(feedbackBytes);
        var decodedFeedback = SidecarFrameCodec.DecodeHmiRegDelta(feedbackBytes!);
        Assert.Contains(decodedFeedback.Entries, e => e.RegIndex == 10 && e.Value == 350);
        Assert.Contains(decodedFeedback.Entries, e => e.RegIndex == 11 && e.Value == 1015);
        Assert.Contains(decodedFeedback.Entries, e => e.RegIndex == 12 && e.Value == 1);
    }

    [Fact]
    public void HandshakeDefaultCpuRunning_StartsInBridgeReadyNotPlcRunSynced()
    {
        var adapter = new LoopbackMockPlcAdapter();
        var evt = adapter.ApplyHandshake(new SidecarHandshakeConfig(
            Driver: "SIEMENS_S7_TCP",
            SessionEpoch: 2));

        Assert.Equal(PlcConnectionState.BridgeReady, evt.State);
        Assert.Equal(SidecarDiagnosticCodes.PlcCpuStopped, evt.Code);
    }

    [Fact]
    public void SidecarPlcAddressParser_ResolvesSiemensPhysicalIw96ToAnalogSlot16()
    {
        Assert.True(SidecarPlcAddressParser.TryParse(PlcAddressBrand.Siemens, "IW96", out var iw96));
        var rule = new SidecarIoMappingRule("ai_tower_level", "AI", UpiChannel: 0, PlcAddress: "IW96");
        Assert.True(SidecarPlcAddressParser.TryResolveRuleAnalogSlot(rule, iw96!, out var slotIw96));
        Assert.Equal(16, slotIw96);

        Assert.True(SidecarPlcAddressParser.TryParse(PlcAddressBrand.Siemens, "IW64", out var iw64));
        Assert.True(SidecarPlcAddressParser.TryResolveAnalogSlot(iw64!, "AI", out var slotIw64));
        Assert.Equal(0, slotIw64);

        Assert.True(SidecarPlcAddressParser.TryParse(PlcAddressBrand.Siemens, "QW80", out var qw80));
        Assert.True(SidecarPlcAddressParser.TryResolveAnalogSlot(qw80!, "AO", out var slotQw80));
        Assert.Equal(0, slotQw80);

        Assert.True(SidecarPlcAddressParser.TryParse(PlcAddressBrand.Mitsubishi, "D100", out var d100));
        Assert.True(SidecarPlcAddressParser.TryResolveAnalogSlot(d100!, "AI", out var slotD100));
        Assert.Equal(0, slotD100);
    }

    [Fact]
    public void ModbusMappedIoSynchronizer_TouchesOnlyAssignedAddressesAndNeverWritesUnmappedCoils()
    {
        var spy = new SpyModbusTransport();
        spy.CoilsToRead[0] = true; // Y000 = ON
        spy.RegistersToRead[200] = 1500; // D200 = 1500

        var di = new byte[SidecarProtocolConstants.BitPayloadBytes];
        Assert.True(SidecarPlcAddressParser.TryParse(PlcAddressBrand.Mitsubishi, "M100", out var parsedM100));
        Assert.True(SidecarPlcAddressParser.TryResolveBitSlot(parsedM100!, out var m100Slot));
        Assert.Equal(228, m100Slot); // M area segregated to 128..255 so M0 never aliases X000
        SidecarPlcAddressParser.SetBit(di, m100Slot, true); // M100 = 1
        var ai = new short[SidecarProtocolConstants.AnalogChannelCount];
        ai[0] = 2400; // D100 -> slot 0

        var incoming = new IoCycleFrame(1, 1, di, ai);
        var doBits = new byte[SidecarProtocolConstants.BitPayloadBytes];
        var aoValues = new short[SidecarProtocolConstants.AnalogChannelCount];

        // Map ONLY 4 explicit points (M100 DI, Y000 DO, D100 AI, D200 AO)
        var mappings = new List<SidecarIoMappingRule>
        {
            new("btn_start", "DI", 0, "M100"),
            new("pump_motor", "DO", 0, "Y000"),
            new("ai_level", "AI", 0, "D100"),
            new("ao_freq", "AO", 0, "D200"),
        };

        ModbusMappedIoSynchronizer.Sync(spy, incoming, mappings, doBits, aoValues);

        // Strictly ONLY M100 (coil 8192 + 100 = 8292) was written; coils 0..15 were NEVER written!
        Assert.Single(spy.WrittenCoils);
        Assert.Equal((8292, true), spy.WrittenCoils[0]);
        Assert.DoesNotContain(spy.WrittenCoils, w => w.Address >= 0 && w.Address < 16);

        // Strictly ONLY Y000 (coil 0) was read
        Assert.Single(spy.ReadCoilAddresses);
        Assert.Equal(0, spy.ReadCoilAddresses[0]);
        Assert.True(SidecarPlcAddressParser.GetBit(doBits, 0));

        // Strictly ONLY D100 written and D200 read
        Assert.Single(spy.WrittenRegisters);
        Assert.Equal((100, (short)2400), spy.WrittenRegisters[0]);
        Assert.Single(spy.ReadRegisterAddresses);
        Assert.Equal(200, spy.ReadRegisterAddresses[0]);
        Assert.Equal((short)1500, aoValues[0]);

        // Empty mapping list MUST perform zero reads and zero writes
        var emptySpy = new SpyModbusTransport();
        ModbusMappedIoSynchronizer.Sync(emptySpy, incoming, [], doBits, aoValues);
        Assert.Empty(emptySpy.WrittenCoils);
        Assert.Empty(emptySpy.ReadCoilAddresses);
        Assert.Empty(emptySpy.WrittenRegisters);
        Assert.Empty(emptySpy.ReadRegisterAddresses);
    }

    [Fact]
    public void ModbusSessionStateEvaluator_CoversStopRunAndDisconnectWithReadOnlyMappedProbe()
    {
        var mappings = new List<SidecarIoMappingRule>
        {
            new("pump_motor", "DO", 0, "Y000"),
        };

        // 1. Live transport responds on mapped coil -> Probe OK, RUN synced, zero writes
        var liveSpy = new SpyModbusTransport();
        liveSpy.CoilsToRead[0] = false;
        Assert.True(ModbusMappedIoSynchronizer.TryProbeConnection(liveSpy, mappings));
        Assert.Empty(liveSpy.WrittenCoils);
        Assert.Equal((PlcConnectionState.PlcRunSynced, SidecarDiagnosticCodes.Ok),
            ModbusMappedIoSynchronizer.EvaluateSessionState(requestedCpuRunning: null, probeSucceeded: true));

        // 2. Caller explicitly marks CPU STOP -> BridgeReady (PlcCpuStopped)
        Assert.Equal((PlcConnectionState.BridgeReady, SidecarDiagnosticCodes.PlcCpuStopped),
            ModbusMappedIoSynchronizer.EvaluateSessionState(requestedCpuRunning: false, probeSucceeded: true));

        // 3. Disconnected / unmapped probe failure -> DisconnectedFrozen (ConnectionFailed)
        var offlineSpy = new SpyModbusTransport(); // CoilsToRead empty -> TryReadCoil returns false
        Assert.False(ModbusMappedIoSynchronizer.TryProbeConnection(offlineSpy, mappings));
        Assert.Equal((PlcConnectionState.DisconnectedFrozen, SidecarDiagnosticCodes.ConnectionFailed),
            ModbusMappedIoSynchronizer.EvaluateSessionState(requestedCpuRunning: true, probeSucceeded: false));
    }

    [Fact]
    public void SidecarEnvProbe_MockEnv_SkipsLocalPort102AndSerializesCleanJson()
    {
        var report = SidecarEnvProbe.Collect("x64", isMockEnv: true);
        Assert.Equal("x64", report.Arch);
        Assert.True(report.IsMockEnv);
        Assert.Null(report.LocalhostPort102Listening);
        Assert.Null(report.Port102OwnerKind);
        Assert.Null(report.NetToPlcSimRunning);
        Assert.False(string.IsNullOrWhiteSpace(report.DotnetVersion));

        var json = JsonSerializer.Serialize(report, SidecarJson.Options);
        Assert.Contains("\"arch\":\"x64\"", json);
        Assert.Contains("\"isMockEnv\":true", json);
    }

    [Fact]
    public void SidecarEnvProbe_ClassifiesPort102ListenersAndDistinguishesS7DosFromNetToPlcSim()
    {
        Assert.Equal((Port102OwnerKinds.S7Dos, "S7DOS Help Service"), SidecarEnvProbe.ClassifyPort102Process("s7oiehsx64"));
        Assert.Equal((Port102OwnerKinds.S7Dos, "S7DOS Help Service"), SidecarEnvProbe.ClassifyPort102Process("s7oiehsx64.exe"));
        Assert.Equal((Port102OwnerKinds.NetToPlcSim, "NetToPLCSim 仿真转发"), SidecarEnvProbe.ClassifyPort102Process("NetToPLCSim"));
        Assert.Equal((Port102OwnerKinds.Other, (string?)null), SidecarEnvProbe.ClassifyPort102Process("custom-proxy"));
        Assert.Equal((Port102OwnerKinds.Unknown, (string?)null), SidecarEnvProbe.ClassifyPort102Process(null));

        Assert.True(SidecarEnvProbe.IsPlcSimProcessName("Siemens.Simatic.PlcSim.Compact"));
        Assert.True(SidecarEnvProbe.IsPlcSimProcessName("Siemens.Simatic.PlcSim.VplcHost"));
        Assert.False(SidecarEnvProbe.IsPlcSimProcessName("NetToPLCSim"));
        Assert.True(SidecarEnvProbe.IsNetToPlcSimProcessName("NetToPLCSim"));

        // Wildcard 0.0.0.0:102 held by s7oiehsx64 (exact field scenario)
        var s7dosListeners = new List<Port102ListenerInfo>
        {
            new("0.0.0.0", 102, 7080, "s7oiehsx64", Port102OwnerKinds.S7Dos, "S7DOS Help Service"),
        };
        var s7dosSummary = SidecarEnvProbe.BuildPort102Summary("127.0.0.1", s7dosListeners, netToPlcSimRunning: false, plcSimProcessRunning: true);
        Assert.True(s7dosSummary.Listening);
        Assert.Equal(Port102OwnerKinds.S7Dos, s7dosSummary.OwnerKind);
        Assert.Equal("s7oiehsx64", s7dosSummary.OwnerProcessName);
        Assert.Equal(7080, s7dosSummary.OwnerPid);
        Assert.True(s7dosSummary.PlcSimProcessRunning);

        // NetToPLCSim listening on local NIC 192.168.0.3:102 while target is 127.0.0.1 -> not listening on 127.0.0.1, but preserved in Listeners
        var nicNetToListeners = new List<Port102ListenerInfo>
        {
            new("192.168.0.3", 102, 4321, "NetToPLCSim", Port102OwnerKinds.NetToPlcSim, "NetToPLCSim 仿真转发"),
        };
        var mismatchSummary = SidecarEnvProbe.BuildPort102Summary("127.0.0.1", nicNetToListeners, netToPlcSimRunning: true, plcSimProcessRunning: true);
        Assert.False(mismatchSummary.Listening);
        Assert.Equal(Port102OwnerKinds.None, mismatchSummary.OwnerKind);
        Assert.NotNull(mismatchSummary.Listeners);
        Assert.Single(mismatchSummary.Listeners!);

        var matchedNicSummary = SidecarEnvProbe.BuildPort102Summary("192.168.0.3", nicNetToListeners, netToPlcSimRunning: true, plcSimProcessRunning: true);
        Assert.True(matchedNicSummary.Listening);
        Assert.Equal(Port102OwnerKinds.NetToPlcSim, matchedNicSummary.OwnerKind);
        Assert.Equal(4321, matchedNicSummary.OwnerPid);
    }

    [Fact]
    public void SidecarEnvProbe_EvaluateSiemensG1Precheck_BlocksNonLocalIpAndS7DosOccupationAndAllowsNetToPlcSim()
    {
        var localIps = new[] { "127.0.0.1", "192.168.0.3" };
        var s7dosProbe = SidecarEnvProbe.BuildPort102Summary(
            "127.0.0.1",
            [new Port102ListenerInfo("0.0.0.0", 102, 7080, "s7oiehsx64", Port102OwnerKinds.S7Dos, "S7DOS Help Service")],
            netToPlcSimRunning: false,
            plcSimProcessRunning: true);

        // 1. User mistakenly enters PLCSIM internal CPU IP 192.168.0.1 in G1 channel -> blocked before any LAN TCP connect!
        var nonLocalEvt = SidecarEnvProbe.EvaluateSiemensG1Precheck(
            sessionEpoch: 2,
            host: "192.168.0.1",
            port: 102,
            isAdmin: false,
            localIpv4Addresses: localIps,
            port102Probe: s7dosProbe);
        Assert.NotNull(nonLocalEvt);
        Assert.Equal(PlcConnectionState.Configured, nonLocalEvt!.State);
        Assert.Equal(SidecarDiagnosticCodes.NetToPlcSimNonLocalHost, nonLocalEvt.Code);
        Assert.Equal(SidecarConnectionStages.BridgeCheck, nonLocalEvt.FailureStage);
        Assert.Equal("non_local_g1_host:192.168.0.1", nonLocalEvt.RawError);
        Assert.True(nonLocalEvt.RequiresAdminForPortRelease);
        Assert.Contains("s7oiehsx64", nonLocalEvt.Detail!);

        // 2. User enters 127.0.0.1 while port 102 is held by S7DOS -> returns Port102Occupied naming s7oiehsx64 & PID 7080
        var s7dosEvt = SidecarEnvProbe.EvaluateSiemensG1Precheck(
            sessionEpoch: 3,
            host: "127.0.0.1",
            port: 102,
            isAdmin: false,
            localIpv4Addresses: localIps,
            port102Probe: s7dosProbe);
        Assert.NotNull(s7dosEvt);
        Assert.Equal(SidecarDiagnosticCodes.Port102Occupied, s7dosEvt!.Code);
        Assert.Equal(SidecarConnectionStages.BridgeCheck, s7dosEvt.FailureStage);
        Assert.Contains("s7oiehsx64", s7dosEvt.Detail!);
        Assert.Contains("7080", s7dosEvt.Detail!);
        Assert.Equal("port_102_owned_by_s7dos:s7oiehsx64(pid=7080)", s7dosEvt.RawError);
        Assert.True(s7dosEvt.RequiresAdminForPortRelease);

        // 3. Port 102 not listening on 127.0.0.1, but NetToPLCSim listens on local NIC 192.168.0.3 -> actionable hint
        var otherNicProbe = SidecarEnvProbe.BuildPort102Summary(
            "127.0.0.1",
            [new Port102ListenerInfo("192.168.0.3", 102, 5120, "NetToPLCSim", Port102OwnerKinds.NetToPlcSim, "NetToPLCSim 仿真转发")],
            netToPlcSimRunning: true,
            plcSimProcessRunning: true);
        var mismatchEvt = SidecarEnvProbe.EvaluateSiemensG1Precheck(4, "127.0.0.1", 102, true, localIps, otherNicProbe);
        Assert.NotNull(mismatchEvt);
        Assert.Equal(SidecarDiagnosticCodes.NetToPlcSimRequired, mismatchEvt!.Code);
        Assert.Contains("192.168.0.3", mismatchEvt.Detail!);

        // 4. NetToPLCSim listening on 127.0.0.1:102 -> precheck passes (returns null)
        var readyProbe = SidecarEnvProbe.BuildPort102Summary(
            "127.0.0.1",
            [new Port102ListenerInfo("127.0.0.1", 102, 5120, "NetToPLCSim", Port102OwnerKinds.NetToPlcSim, "NetToPLCSim 仿真转发")],
            netToPlcSimRunning: true,
            plcSimProcessRunning: true);
        var okResult = SidecarEnvProbe.EvaluateSiemensG1Precheck(5, "127.0.0.1", 102, true, localIps, readyProbe);
        Assert.Null(okResult);

        // 5. NetToPLCSim listening on local NIC 192.168.0.3:102 and user configured 192.168.0.3 -> precheck passes
        var readyNicProbe = SidecarEnvProbe.BuildPort102Summary(
            "192.168.0.3",
            [new Port102ListenerInfo("192.168.0.3", 102, 5120, "NetToPLCSim", Port102OwnerKinds.NetToPlcSim, "NetToPLCSim 仿真转发")],
            netToPlcSimRunning: true,
            plcSimProcessRunning: true);
        Assert.Null(SidecarEnvProbe.EvaluateSiemensG1Precheck(6, "192.168.0.3", 102, true, localIps, readyNicProbe));
    }

    [Fact]
    public void SidecarDetailFormatter_FlattensNewlinesAndCapsLength()
    {
        var ex = new InvalidOperationException("Line1\r\nLine2\n" + new string('A', 220));
        var formatted = SidecarDetailFormatter.FormatException(ex);
        Assert.StartsWith("InvalidOperationException: Line1  Line2 ", formatted);
        Assert.DoesNotContain('\n', formatted);
        Assert.DoesNotContain('\r', formatted);
        Assert.EndsWith("...", formatted);
    }

    [Fact]
    public void SidecarPlcAddressParser_ParsesGenericModbusSymbolicAndModiconAddressesWithOffsetControl()
    {
        Assert.True(SidecarPlcAddressParser.TryParse(PlcAddressBrand.Modbus, "C0", out var c0));
        Assert.True(SidecarPlcAddressParser.TryResolveGenericModbusAddress(c0!, zeroBased: true, out var k0, out var w0));
        Assert.Equal(ModbusRegisterKind.Coil, k0);
        Assert.Equal(0, w0);

        Assert.True(SidecarPlcAddressParser.TryParse(PlcAddressBrand.Modbus, "COIL100", out var coil100));
        Assert.Equal("C100", coil100!.Canonical);
        Assert.True(SidecarPlcAddressParser.TryResolveGenericModbusAddress(coil100, zeroBased: false, out var k100, out var w100));
        Assert.Equal(ModbusRegisterKind.Coil, k100);
        Assert.Equal(99, w100); // 1-based addressing shifts C100 -> wire 99

        Assert.True(SidecarPlcAddressParser.TryParse(PlcAddressBrand.Modbus, "10005", out var di4));
        Assert.Equal("DI4", di4!.Canonical);
        Assert.True(SidecarPlcAddressParser.TryResolveGenericModbusAddress(di4, zeroBased: true, out var kDi, out var wDi));
        Assert.Equal(ModbusRegisterKind.DiscreteInput, kDi);
        Assert.Equal(4, wDi);

        Assert.True(SidecarPlcAddressParser.TryParse(PlcAddressBrand.Modbus, "30010", out var ir9));
        Assert.Equal("IR9", ir9!.Canonical);
        Assert.True(SidecarPlcAddressParser.TryResolveGenericModbusAddress(ir9, zeroBased: true, out var kIr, out var wIr));
        Assert.Equal(ModbusRegisterKind.InputRegister, kIr);
        Assert.Equal(9, wIr);

        Assert.True(SidecarPlcAddressParser.TryParse(PlcAddressBrand.Modbus, "40001", out var hr0));
        Assert.Equal("HR0", hr0!.Canonical);
        Assert.True(SidecarPlcAddressParser.TryResolveGenericModbusAddress(hr0, zeroBased: true, out var kHr, out var wHr));
        Assert.Equal(ModbusRegisterKind.HoldingRegister, kHr);
        Assert.Equal(0, wHr);

        Assert.False(SidecarPlcAddressParser.TryParse(PlcAddressBrand.Modbus, "Q0.0", out _));
    }

    [Fact]
    public void BatchIoPlanner_CoalescesByteAndModbusSpansAndTracksWriteOnChange()
    {
        // S7 byte spans: Q0..Q2 (contiguous) + Q5 (gap=2 <= 4 -> merges Q0..Q6) + Q20 (gap > 4 -> separate) + DB1.DBB0..3
        var byteSpans = BatchIoPlanner.CoalesceByteSpans([
            ("Q", 0, 0, 1),
            ("Q", 0, 1, 1),
            ("Q", 0, 5, 1),
            ("Q", 0, 20, 2),
            ("DB", 1, 0, 2),
            ("DB", 1, 2, 2),
        ]);
        Assert.Equal(3, byteSpans.Count);
        Assert.Contains(byteSpans, s => s.Area == "Q" && s.DbNumber == 0 && s.StartByte == 0 && s.ByteCount == 6);
        Assert.Contains(byteSpans, s => s.Area == "Q" && s.DbNumber == 0 && s.StartByte == 20 && s.ByteCount == 2);
        Assert.Contains(byteSpans, s => s.Area == "DB" && s.DbNumber == 1 && s.StartByte == 0 && s.ByteCount == 4);

        // Modbus spans default to maxGap = 0 (strictly contiguous) so unmapped reserved registers
        // between sparse addresses (e.g. 103..104 between 102 and 105) are never bridged:
        // Coils [100..102 count=3], [105 count=1]; HR [200..201 count=2] -> 3 spans
        var mbSpans = BatchIoPlanner.CoalesceModbusReadSpans([
            (ModbusRegisterKind.Coil, 100),
            (ModbusRegisterKind.Coil, 101),
            (ModbusRegisterKind.Coil, 102),
            (ModbusRegisterKind.Coil, 105),
            (ModbusRegisterKind.HoldingRegister, 200),
            (ModbusRegisterKind.HoldingRegister, 201),
        ]);
        Assert.Equal(3, mbSpans.Count);
        Assert.Contains(mbSpans, s => s.Kind == ModbusRegisterKind.Coil && s.StartAddress == 100 && s.Count == 3);
        Assert.Contains(mbSpans, s => s.Kind == ModbusRegisterKind.Coil && s.StartAddress == 105 && s.Count == 1);
        Assert.Contains(mbSpans, s => s.Kind == ModbusRegisterKind.HoldingRegister && s.StartAddress == 200 && s.Count == 2);

        // WriteOnChangeCache skips unchanged steady cycles and forces periodic refresh
        var cache = new WriteOnChangeCache(fullRefreshIntervalCycles: 3);
        var f0 = cache.BeginCycleForceRefresh();
        Assert.True(f0);
        Assert.True(cache.ShouldWriteBit("C:0", true, f0));

        var f1 = cache.BeginCycleForceRefresh();
        Assert.False(f1);
        Assert.False(cache.ShouldWriteBit("C:0", true, f1)); // unchanged -> skipped
        Assert.True(cache.ShouldWriteBit("C:0", false, f1)); // changed -> emitted

        var f2 = cache.BeginCycleForceRefresh();
        Assert.True(f2); // reached interval -> full refresh
        Assert.True(cache.ShouldWriteBit("C:0", false, f2));
    }

    [Fact]
    public void ModbusMappedIoSynchronizer_SyncCoalesced_BatchesReadsSkipsUnchangedWritesAndReadsRunStatus()
    {
        var spy = new SpyModbusTransport();
        spy.CoilsToRead[100] = true;
        spy.CoilsToRead[101] = false;
        spy.CoilsToRead[102] = true;
        spy.CoilsToRead[500] = true; // optional RUN coil
        spy.RegistersToRead[100] = 5000;
        spy.RegistersToRead[101] = 2500;

        var di = new byte[SidecarProtocolConstants.BitPayloadBytes];
        SidecarPlcAddressParser.SetBit(di, 0, true);
        var ai = new short[SidecarProtocolConstants.AnalogChannelCount];
        ai[0] = 3200;

        var mappings = new List<SidecarIoMappingRule>
        {
            new("btn_start", "DI", 0, "C0", FrameSlot: 0),
            new("out_0", "DO", 0, "C100", FrameSlot: 0),
            new("out_1", "DO", 1, "C101", FrameSlot: 1),
            new("out_2", "DO", 2, "C102", FrameSlot: 2),
            new("ai_0", "AI", 0, "HR0", FrameSlot: 0),
            new("ao_0", "AO", 0, "HR100", FrameSlot: 0),
            new("ao_1", "AO", 1, "HR101", FrameSlot: 1),
        };

        var cache = new WriteOnChangeCache(fullRefreshIntervalCycles: 25);
        var doBits = new byte[SidecarProtocolConstants.BitPayloadBytes];
        var aoValues = new short[SidecarProtocolConstants.AnalogChannelCount];

        // Cycle 1: writes DI/AI and reads DO/AO
        ModbusMappedIoSynchronizer.SyncCoalesced(
            spy, PlcAddressBrand.Modbus, zeroBased: true,
            new IoCycleFrame(1, 1, di, ai), mappings, doBits, aoValues, cache);

        Assert.Single(spy.WrittenCoils);
        Assert.Single(spy.WrittenRegisters);
        Assert.True(SidecarPlcAddressParser.GetBit(doBits, 0));
        Assert.False(SidecarPlcAddressParser.GetBit(doBits, 1));
        Assert.True(SidecarPlcAddressParser.GetBit(doBits, 2));
        Assert.Equal((short)5000, aoValues[0]);
        Assert.Equal((short)2500, aoValues[1]);

        // Cycle 2 with identical DI/AI: write-on-change skips redundant writes!
        ModbusMappedIoSynchronizer.SyncCoalesced(
            spy, PlcAddressBrand.Modbus, zeroBased: true,
            new IoCycleFrame(1, 2, di, ai), mappings, doBits, aoValues, cache);
        Assert.Single(spy.WrittenCoils);
        Assert.Single(spy.WrittenRegisters);

        // Optional RUN status bit: true -> (true, true), false -> (true, false), missing -> (false, false)
        Assert.Equal((true, true), ModbusMappedIoSynchronizer.TryReadRunStatus(spy, "C500", zeroBased: true));
        spy.CoilsToRead[500] = false;
        Assert.Equal((true, false), ModbusMappedIoSynchronizer.TryReadRunStatus(spy, "C500", zeroBased: true));
        Assert.Equal((false, false), ModbusMappedIoSynchronizer.TryReadRunStatus(spy, "C999", zeroBased: true));
    }

    [Fact]
    public void PlcAutoProbeClassifier_PrefersNativeProtocolAndFallsBackToGenericModbusWhenOnlyPort502Responds()
    {
        // Case 1: Native S7 + Modbus both reachable -> S7 wins, fallback=false
        var bothReport = PlcAutoProbeClassifier.BuildReport("192.168.0.1", [
            new PlcAutoProbeCandidate("SIEMENS_S7_TCP", "西门子 S7", 102, true, false, "high", "S7-1200", "ok", "S7_1200", 0, 1),
            new PlcAutoProbeCandidate("MITSUBISHI_MC_TCP", "三菱 MC 3E", 5000, false, false, "none", null, "closed"),
            new PlcAutoProbeCandidate("GENERIC_MODBUS_TCP", "通用 Modbus TCP", 502, true, false, "medium", "Modbus", "ok", ModbusUnitId: 1),
        ]);
        Assert.Equal("SIEMENS_S7_TCP", bothReport.RecommendedDriver);
        Assert.False(bothReport.FallbackToGenericModbus);
        Assert.True(bothReport.Candidates.Single(c => c.Driver == "SIEMENS_S7_TCP").Recommended);

        // Case 2: Only Modbus 502 reachable -> Generic Modbus fallback triggers!
        var fallbackReport = PlcAutoProbeClassifier.BuildReport("192.168.1.10", [
            new PlcAutoProbeCandidate("SIEMENS_S7_TCP", "西门子 S7", 102, false, false, "none", null, "closed"),
            new PlcAutoProbeCandidate("MITSUBISHI_MC_TCP", "三菱 MC 3E", 5000, false, false, "none", null, "closed"),
            new PlcAutoProbeCandidate("GENERIC_MODBUS_TCP", "通用 Modbus TCP", 502, true, false, "medium", "Modbus TCP", "ok", ModbusUnitId: 1),
        ]);
        Assert.Equal("GENERIC_MODBUS_TCP", fallbackReport.RecommendedDriver);
        Assert.True(fallbackReport.FallbackToGenericModbus);
        var mbWinner = fallbackReport.Candidates.Single(c => c.Driver == "GENERIC_MODBUS_TCP");
        Assert.True(mbWinner.Recommended);
        Assert.Equal("fallback", mbWinner.Confidence);

        // Case 3: Nothing reachable -> RecommendedDriver is null
        var noneReport = PlcAutoProbeClassifier.BuildReport("192.168.1.99", [
            new PlcAutoProbeCandidate("SIEMENS_S7_TCP", "西门子 S7", 102, false, false, "none", null, "closed"),
            new PlcAutoProbeCandidate("GENERIC_MODBUS_TCP", "通用 Modbus TCP", 502, false, false, "none", null, "closed"),
        ]);
        Assert.Null(noneReport.RecommendedDriver);
        Assert.False(noneReport.FallbackToGenericModbus);

        // Case 4: Custom port (5020) Modbus fallback & unreachable summaries
        var customPortFallback = PlcAutoProbeClassifier.BuildReport("192.168.1.10", [
            new PlcAutoProbeCandidate("SIEMENS_S7_TCP", "西门子 S7", 5020, false, false, "none", null, "no s7"),
            new PlcAutoProbeCandidate("MITSUBISHI_MC_TCP", "三菱 MC 3E", 5020, false, false, "none", null, "no mc"),
            new PlcAutoProbeCandidate("GENERIC_MODBUS_TCP", "通用 Modbus TCP", 5020, true, false, "high", "Modbus :5020", "ok", ModbusUnitId: 1),
        ], explicitPort: 5020);
        Assert.Equal("GENERIC_MODBUS_TCP", customPortFallback.RecommendedDriver);
        Assert.True(customPortFallback.FallbackToGenericModbus);
        Assert.Contains("5020", customPortFallback.Summary);

        var customPortNone = PlcAutoProbeClassifier.BuildReport("192.168.1.10", [], explicitPort: 5020);
        Assert.Null(customPortNone.RecommendedDriver);
        Assert.Contains("192.168.1.10:5020", customPortNone.Summary);
    }

    [Fact]
    public void PlcProbeTargetParser_ParsesHostAndCustomPortAndRejectsUnsafeInputs()
    {
        Assert.True(PlcProbeTargetParser.TryParse("192.168.0.1", out var h1, out var p1));
        Assert.Equal("192.168.0.1", h1);
        Assert.Null(p1);

        Assert.True(PlcProbeTargetParser.TryParse("192.168.1.10:5020", out var h2, out var p2));
        Assert.Equal("192.168.1.10", h2);
        Assert.Equal(5020, p2);

        // Fullwidth Chinese colon normalized cleanly
        Assert.True(PlcProbeTargetParser.TryParse("192.168.1.10：1502", out var h3, out var p3));
        Assert.Equal("192.168.1.10", h3);
        Assert.Equal(1502, p3);

        // Bracketed IPv6 with & without port
        Assert.True(PlcProbeTargetParser.TryParse("[::1]:5020", out var h4, out var p4));
        Assert.Equal("::1", h4);
        Assert.Equal(5020, p4);

        Assert.True(PlcProbeTargetParser.TryParse("[::1]", out var h5, out var p5));
        Assert.Equal("::1", h5);
        Assert.Null(p5);

        // Reject invalid ports, missing host, whitespace, CLI flag injection, and public internet hosts (PRODUCT.md §3)
        Assert.False(PlcProbeTargetParser.TryParse("", out _, out _));
        Assert.False(PlcProbeTargetParser.TryParse("   ", out _, out _));
        Assert.False(PlcProbeTargetParser.TryParse("--probe-env", out _, out _));
        Assert.False(PlcProbeTargetParser.TryParse("192.168.1.10:0", out _, out _));
        Assert.False(PlcProbeTargetParser.TryParse("192.168.1.10:65536", out _, out _));
        Assert.False(PlcProbeTargetParser.TryParse("192.168.1.10:abc", out _, out _));
        Assert.False(PlcProbeTargetParser.TryParse(":5020", out _, out _));
        Assert.False(PlcProbeTargetParser.TryParse("192.168.1.10 --extra", out _, out _));
        Assert.False(PlcProbeTargetParser.TryParse("8.8.8.8", out _, out _));
        Assert.False(PlcProbeTargetParser.TryParse("1.1.1.1:502", out _, out _));
        Assert.False(PlcProbeTargetParser.TryParse("example.com", out _, out _));
        Assert.False(PlcProbeTargetParser.TryParse("[2001:4860:4860::8888]:502", out _, out _));

        // Private LAN / link-local / loopback / .local remain allowed
        Assert.True(PlcProbeTargetParser.IsAllowedLanHost("127.0.0.1"));
        Assert.True(PlcProbeTargetParser.IsAllowedLanHost("10.0.0.5"));
        Assert.True(PlcProbeTargetParser.IsAllowedLanHost("172.16.4.12"));
        Assert.True(PlcProbeTargetParser.IsAllowedLanHost("192.168.0.1"));
        Assert.True(PlcProbeTargetParser.IsAllowedLanHost("169.254.12.34"));
        Assert.True(PlcProbeTargetParser.IsAllowedLanHost("plc-lab.local"));
    }

    [Fact]
    public void HandshakeValidation_RejectsWrongDirectionAddressesAndOneBasedZeroAndDuplicateSensorWrites()
    {
        // P1-1: Siemens DI bound to output Q0.0 MUST be rejected before opening hardware
        Assert.False(SidecarPlcAddressParser.ValidateHandshakeMappings(
            PlcDriverKind.SiemensS7Tcp,
            modbusZeroBased: true,
            [new SidecarIoMappingRule("btn_start", "DI", 0, "Q0.0", FrameSlot: 0)],
            out var s7Err));
        Assert.Contains("Q0.0", s7Err ?? string.Empty);

        // Siemens AI bound to QW80 and Mitsubishi DI bound to Y000 MUST be rejected
        Assert.False(SidecarPlcAddressParser.ValidateHandshakeMappings(
            PlcDriverKind.SiemensPlcSim,
            modbusZeroBased: true,
            [new SidecarIoMappingRule("ai_temp", "AI", 0, "QW80", FrameSlot: 0)],
            out _));
        Assert.False(SidecarPlcAddressParser.ValidateHandshakeMappings(
            PlcDriverKind.MitsubishiMcTcp,
            modbusZeroBased: true,
            [new SidecarIoMappingRule("btn_start", "DI", 0, "Y000", FrameSlot: 0)],
            out _));

        // P1-5: Modbus 1-based strictly rejects C0 (no 0->0 clamping) & catches C1 + 00001 collision
        Assert.True(SidecarPlcAddressParser.TryParse(PlcAddressBrand.Modbus, "C0", out var c0Parsed) && c0Parsed is not null);
        Assert.False(SidecarPlcAddressParser.TryResolveGenericModbusAddress(c0Parsed, zeroBased: false, out _, out _));

        Assert.False(SidecarPlcAddressParser.ValidateHandshakeMappings(
            PlcDriverKind.GenericModbusTcp,
            modbusZeroBased: false,
            [
                new SidecarIoMappingRule("estop", "DI", 0, "C0", FrameSlot: 0),
                new SidecarIoMappingRule("fault", "DI", 1, "C1", FrameSlot: 1),
            ],
            out _));

        Assert.False(SidecarPlcAddressParser.ValidateHandshakeMappings(
            PlcDriverKind.GenericModbusTcp,
            modbusZeroBased: false,
            [
                new SidecarIoMappingRule("estop", "DI", 0, "C1", FrameSlot: 0),
                new SidecarIoMappingRule("fault", "DI", 1, "00001", FrameSlot: 1),
            ],
            out var dupErr));
        Assert.Contains("冲突", dupErr ?? string.Empty);

        // Valid 1-based Modbus mappings pass cleanly
        Assert.True(SidecarPlcAddressParser.ValidateHandshakeMappings(
            PlcDriverKind.GenericModbusTcp,
            modbusZeroBased: false,
            [
                new SidecarIoMappingRule("estop", "DI", 0, "C1", FrameSlot: 0),
                new SidecarIoMappingRule("fault", "DI", 1, "C2", FrameSlot: 1),
                new SidecarIoMappingRule("vfd_stf", "DO", 0, "C101", FrameSlot: 100),
            ],
            out var okErr));
        Assert.Null(okErr);
    }

    [Fact]
    public void ModbusMappedIoSynchronizer_FallsBackToSingleReadsWhenBlockReadHitsIllegalDataAddress()
    {
        var transport = new BlockRejectingModbusTransport();
        transport.Coils[100] = true;
        transport.Coils[101] = true;
        transport.HoldingRegisters[200] = 5000;
        transport.HoldingRegisters[201] = 7500;

        var di = new byte[SidecarProtocolConstants.BitPayloadBytes];
        var ai = new short[SidecarProtocolConstants.AnalogChannelCount];
        var doBits = new byte[SidecarProtocolConstants.BitPayloadBytes];
        var aoValues = new short[SidecarProtocolConstants.AnalogChannelCount];

        var mappings = new List<SidecarIoMappingRule>
        {
            new("do_0", "DO", 0, "C100", FrameSlot: 100),
            new("do_1", "DO", 1, "C101", FrameSlot: 101),
            new("ao_0", "AO", 0, "HR200", FrameSlot: 0),
            new("ao_1", "AO", 1, "HR201", FrameSlot: 1),
        };

        // Even when a slave rejects multi-point reads with IllegalDataAddress (0x02),
        // SyncCoalesced gracefully falls back to per-point reads without freezing the session!
        ModbusMappedIoSynchronizer.SyncCoalesced(
            transport,
            PlcAddressBrand.Modbus,
            zeroBased: true,
            new IoCycleFrame(1, 1, di, ai),
            mappings,
            doBits,
            aoValues);

        Assert.True(SidecarPlcAddressParser.GetBit(doBits, 100));
        Assert.True(SidecarPlcAddressParser.GetBit(doBits, 101));
        Assert.Equal((short)5000, aoValues[0]);
        Assert.Equal((short)7500, aoValues[1]);
        Assert.True(transport.SinglePointFallbackCount >= 4);
    }

    [Fact]
    public async Task ModbusTcpFrameClient_RoundTripsAllFunctionCodesAndExceptionsOverLoopback()
    {
        // Pure loopback (127.0.0.1:0) mock Modbus TCP slave — never touches LAN hardware
        var coils = new bool[256];
        var discreteInputs = new bool[256];
        var holdingRegs = new short[256];
        var inputRegs = new short[256];
        discreteInputs[2] = true;
        discreteInputs[4] = true;
        inputRegs[3] = 4321;

        using var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        var port = ((IPEndPoint)listener.LocalEndpoint).Port;

        using var serverCts = new CancellationTokenSource(TimeSpan.FromSeconds(5));
        var serverTask = Task.Run(async () =>
        {
            using var client = await listener.AcceptTcpClientAsync(serverCts.Token);
            using var stream = client.GetStream();
            var mbap = new byte[7];
            while (!serverCts.IsCancellationRequested)
            {
                var read = 0;
                while (read < 7)
                {
                    var n = await stream.ReadAsync(mbap.AsMemory(read, 7 - read), serverCts.Token);
                    if (n == 0) return;
                    read += n;
                }
                var txId = BinaryPrimitives.ReadUInt16BigEndian(mbap.AsSpan(0, 2));
                var len = BinaryPrimitives.ReadUInt16BigEndian(mbap.AsSpan(4, 2));
                var unitId = mbap[6];
                var pdu = new byte[len - 1];
                var pRead = 0;
                while (pRead < pdu.Length)
                {
                    var n = await stream.ReadAsync(pdu.AsMemory(pRead, pdu.Length - pRead), serverCts.Token);
                    if (n == 0) return;
                    pRead += n;
                }

                var fc = pdu[0];
                var addr = BinaryPrimitives.ReadUInt16BigEndian(pdu.AsSpan(1, 2));
                var param = BinaryPrimitives.ReadUInt16BigEndian(pdu.AsSpan(3, 2));
                byte[] respPdu;

                if (addr >= 200)
                {
                    // Return Modbus IllegalDataAddress (0x02) exception
                    respPdu = [(byte)(fc | 0x80), 0x02];
                }
                else if (fc is 0x01 or 0x02)
                {
                    var src = fc == 0x01 ? coils : discreteInputs;
                    var byteCount = (param + 7) / 8;
                    respPdu = new byte[2 + byteCount];
                    respPdu[0] = fc;
                    respPdu[1] = (byte)byteCount;
                    for (var i = 0; i < param; i++)
                    {
                        if (src[addr + i]) respPdu[2 + (i >> 3)] |= (byte)(1 << (i & 7));
                    }
                }
                else if (fc is 0x03 or 0x04)
                {
                    var src = fc == 0x03 ? holdingRegs : inputRegs;
                    respPdu = new byte[2 + param * 2];
                    respPdu[0] = fc;
                    respPdu[1] = (byte)(param * 2);
                    for (var i = 0; i < param; i++)
                    {
                        BinaryPrimitives.WriteInt16BigEndian(respPdu.AsSpan(2 + i * 2, 2), src[addr + i]);
                    }
                }
                else if (fc == 0x05)
                {
                    coils[addr] = param == 0xFF00;
                    respPdu = pdu;
                }
                else if (fc == 0x06)
                {
                    holdingRegs[addr] = unchecked((short)param);
                    respPdu = pdu;
                }
                else
                {
                    respPdu = [(byte)(fc | 0x80), 0x01];
                }

                var respFrame = new byte[7 + respPdu.Length];
                BinaryPrimitives.WriteUInt16BigEndian(respFrame.AsSpan(0, 2), txId);
                BinaryPrimitives.WriteUInt16BigEndian(respFrame.AsSpan(2, 2), 0);
                BinaryPrimitives.WriteUInt16BigEndian(respFrame.AsSpan(4, 2), (ushort)(1 + respPdu.Length));
                respFrame[6] = unitId;
                respPdu.CopyTo(respFrame, 7);
                await stream.WriteAsync(respFrame, serverCts.Token);
            }
        });

        using (var modbus = new ModbusTcpFrameClient("127.0.0.1", port, unitId: 7, ioTimeoutMs: 1000))
        {
            modbus.Connect(connectTimeoutMs: 1500);
            Assert.True(modbus.IsConnected);

            // FC05 + FC01
            modbus.WriteSingleCoil(10, true);
            modbus.WriteSingleCoil(12, true);
            var readCoils = modbus.ReadCoilsBlock(10, 4);
            Assert.Equal([true, false, true, false], readCoils);

            // FC02
            var readDis = modbus.ReadDiscreteInputsBlock(1, 4);
            Assert.Equal([false, true, false, true], readDis);

            // FC06 + FC03
            modbus.WriteSingleRegister(20, 1234);
            modbus.WriteSingleRegister(21, -567);
            var readHrs = modbus.ReadHoldingRegistersBlock(20, 2);
            Assert.Equal([(short)1234, (short)-567], readHrs);

            // FC04
            var readIrs = modbus.ReadInputRegistersBlock(3, 1);
            Assert.Equal([(short)4321], readIrs);

            // Modbus exception decoding (address 220 -> 0x02 IllegalDataAddress)
            var ex = Assert.Throws<IOException>(() => modbus.ReadHoldingRegisters(220, 1));
            Assert.Contains("IllegalDataAddress", ex.Message);
        }

        await serverTask;
    }

    [Fact]
    public void BatchIoPlanner_ChunkItemsAndDeferredForceRefresh_PreventPduOverflowAndCpuPollCollisions()
    {
        // 1. ChunkItems keeps S7 multi-write PDUs bounded (<= 8 items per PDU)
        Assert.Empty(BatchIoPlanner.ChunkItems<int>([]));

        var fourItems = Enumerable.Range(0, 4).ToArray(); // A-03: 4 DI bits -> 1 single PDU!
        var chunks4 = BatchIoPlanner.ChunkItems(fourItems);
        Assert.Single(chunks4);
        Assert.Equal([0, 1, 2, 3], chunks4[0]);

        var fifteenItems = Enumerable.Range(0, 15).ToArray(); // A-19: 15 DI bits -> 2 PDUs (8 + 7)!
        var chunks15 = BatchIoPlanner.ChunkItems(fifteenItems);
        Assert.Equal(2, chunks15.Count);
        Assert.Equal(8, chunks15[0].Count);
        Assert.Equal(7, chunks15[1].Count);

        // 2. WriteOnChangeCache defers full refresh when colliding with a CPU-status poll cycle
        //    and never double-fires on the cycle immediately following a periodic refresh.
        var cache = new WriteOnChangeCache(fullRefreshIntervalCycles: 3);
        Assert.True(cache.BeginCycleForceRefresh(allowForceRefresh: true));   // Cycle 1: initial full sync
        Assert.False(cache.BeginCycleForceRefresh(allowForceRefresh: true));  // Cycle 2
        Assert.False(cache.BeginCycleForceRefresh(allowForceRefresh: false)); // Cycle 3: deferred by CPU poll
        Assert.True(cache.BeginCycleForceRefresh(allowForceRefresh: true));   // Cycle 4: deferred refresh runs
        Assert.False(cache.BeginCycleForceRefresh(allowForceRefresh: true));  // Cycle 5: NO duplicate refresh!
        Assert.True(cache.BeginCycleForceRefresh(allowForceRefresh: true));   // Cycle 6: next periodic refresh

        // 3. P2-3: S7 multi-write fallback NEVER retries AggregateException (partial success) or IO/Socket errors;
        //    ONLY pre-execution PDU-size rejections are eligible for sequential fallback.
        var partialAgg = new AggregateException(new InvalidOperationException("Write failed for DB99.DBX0.0"));
        Assert.False(BatchIoPlanner.IsPreExecutionS7MultiWriteRejection(partialAgg));
        Assert.False(BatchIoPlanner.IsPreExecutionS7MultiWriteRejection(new IOException("broken pipe")));
        Assert.False(BatchIoPlanner.IsPreExecutionS7MultiWriteRejection(new SocketException()));
        Assert.True(BatchIoPlanner.IsPreExecutionS7MultiWriteRejection(
            new Exception("The maximum PDU size of 240 bytes would be exceeded by this write operation.")));
        Assert.Contains("DB99.DBX0.0", BatchIoPlanner.FormatS7WriteException(partialAgg));
    }

    [Fact]
    public void EpochAbortAndDriverMetrics_PreventQueuedWritesAfterFreezeAndReportRealWriteReadCounts()
    {
        // P1-2: RequestAbortEpoch immediately blocks queued binary frames for the frozen epoch
        var adapter = new LoopbackMockPlcAdapter();
        adapter.ApplyHandshake(new SidecarHandshakeConfig("SIEMENS_PLCSIM", SessionEpoch: 4, CpuRunning: true));
        var frameBytes = SidecarFrameCodec.EncodeIoCycle(new IoCycleFrame(
            4, 1, new byte[SidecarProtocolConstants.BitPayloadBytes], new short[SidecarProtocolConstants.AnalogChannelCount]));
        Assert.NotNull(adapter.HandleBinaryFrame(frameBytes));

        adapter.RequestAbortEpoch(4);
        Assert.True(adapter.IsEpochAborted(4));
        Assert.Null(adapter.HandleBinaryFrame(frameBytes));

        // Re-handshake with newer epoch clears abort gate cleanly
        adapter.ApplyHandshake(new SidecarHandshakeConfig("SIEMENS_PLCSIM", SessionEpoch: 5, CpuRunning: true));
        Assert.False(adapter.IsEpochAborted(5));

        // P1-2 + Diag-3: Modbus SyncCoalesced reports truthful write/read counts and honors isAborted guard
        var spy = new SpyModbusTransport();
        spy.CoilsToRead[100] = true;
        spy.RegistersToRead[200] = 350;
        var mappings = new List<SidecarIoMappingRule>
        {
            new("di_0", "DI", 0, "C0", FrameSlot: 0),
            new("do_0", "DO", 0, "C100", FrameSlot: 0),
            new("ai_0", "AI", 0, "HR0", FrameSlot: 0),
            new("ao_0", "AO", 0, "HR200", FrameSlot: 0),
        };
        var di = new byte[SidecarProtocolConstants.BitPayloadBytes];
        var ai = new short[SidecarProtocolConstants.AnalogChannelCount];
        var doBits = new byte[SidecarProtocolConstants.BitPayloadBytes];
        var aoValues = new short[SidecarProtocolConstants.AnalogChannelCount];
        var cache = new WriteOnChangeCache(fullRefreshIntervalCycles: 25);

        // When aborted before writes start, ZERO writes reach the PLC
        var abortedSpy = new SpyModbusTransport();
        var (abortedWrites, abortedReads) = ModbusMappedIoSynchronizer.SyncCoalesced(
            abortedSpy, PlcAddressBrand.Modbus, zeroBased: true,
            new IoCycleFrame(4, 1, di, ai), mappings, doBits, aoValues, cache,
            allowForceRefresh: true, isAborted: () => true);
        Assert.Equal(0, abortedWrites);
        Assert.Equal(0, abortedReads);
        Assert.Empty(abortedSpy.WrittenCoils);
        Assert.Empty(abortedSpy.WrittenRegisters);

        // Healthy Cycle #1 writes 2 points and reads 2 spans; Cycle #2 skips unchanged writes
        var (w1, r1) = ModbusMappedIoSynchronizer.SyncCoalesced(
            spy, PlcAddressBrand.Modbus, zeroBased: true,
            new IoCycleFrame(5, 1, di, ai), mappings, doBits, aoValues, cache,
            allowForceRefresh: true, isAborted: () => false);
        Assert.Equal(2, w1);
        Assert.Equal(2, r1);

        var (w2, r2) = ModbusMappedIoSynchronizer.SyncCoalesced(
            spy, PlcAddressBrand.Modbus, zeroBased: true,
            new IoCycleFrame(5, 2, di, ai), mappings, doBits, aoValues, cache,
            allowForceRefresh: true, isAborted: () => false);
        Assert.Equal(0, w2);
        Assert.Equal(2, r2);
    }

    private sealed class SpyModbusTransport : IModbusIoTransport
    {
        public List<(int Address, bool Value)> WrittenCoils { get; } = [];
        public List<int> ReadCoilAddresses { get; } = [];
        public List<(int Address, short Value)> WrittenRegisters { get; } = [];
        public List<int> ReadRegisterAddresses { get; } = [];
        public Dictionary<int, bool> CoilsToRead { get; } = [];
        public Dictionary<int, short> RegistersToRead { get; } = [];

        public void WriteCoil(int address, bool value) => WrittenCoils.Add((address, value));

        public bool TryReadCoil(int address, out bool value)
        {
            ReadCoilAddresses.Add(address);
            return CoilsToRead.TryGetValue(address, out value);
        }

        public void WriteHoldingRegister(int address, short value) => WrittenRegisters.Add((address, value));

        public bool TryReadHoldingRegister(int address, out short value)
        {
            ReadRegisterAddresses.Add(address);
            return RegistersToRead.TryGetValue(address, out value);
        }
    }

    private sealed class BlockRejectingModbusTransport : IModbusIoTransport
    {
        public Dictionary<int, bool> Coils { get; } = [];
        public Dictionary<int, short> HoldingRegisters { get; } = [];
        public int SinglePointFallbackCount { get; private set; }

        public void WriteCoil(int address, bool value) => Coils[address] = value;
        public void WriteHoldingRegister(int address, short value) => HoldingRegisters[address] = value;

        public bool TryReadCoil(int address, out bool value) => Coils.TryGetValue(address, out value);
        public bool TryReadHoldingRegister(int address, out short value) => HoldingRegisters.TryGetValue(address, out value);

        public bool[] ReadCoilsBlock(int startAddress, int count)
        {
            if (count > 1)
            {
                throw new IOException("modbus_exception(fc=0x01,code=0x02:IllegalDataAddress)");
            }
            SinglePointFallbackCount++;
            return [Coils.GetValueOrDefault(startAddress)];
        }

        public short[] ReadHoldingRegistersBlock(int startAddress, int count)
        {
            if (count > 1)
            {
                throw new IOException("modbus_exception(fc=0x03,code=0x02:IllegalDataAddress)");
            }
            SinglePointFallbackCount++;
            return [HoldingRegisters.GetValueOrDefault(startAddress)];
        }
    }

    private sealed class FragmentedTestWebSocket(IReadOnlyList<(byte[] Data, bool EndOfMessage)> fragments) : WebSocket
    {
        private int _index;

        public override WebSocketCloseStatus? CloseStatus => null;
        public override string? CloseStatusDescription => null;
        public override WebSocketState State => WebSocketState.Open;
        public override string? SubProtocol => null;

        public override Task<WebSocketReceiveResult> ReceiveAsync(
            ArraySegment<byte> buffer,
            CancellationToken cancellationToken)
        {
            var (data, endOfMessage) = fragments[_index++];
            data.CopyTo(buffer.Array!, buffer.Offset);
            return Task.FromResult(new WebSocketReceiveResult(data.Length, WebSocketMessageType.Binary, endOfMessage));
        }

        public override void Abort() { }
        public override Task CloseAsync(WebSocketCloseStatus closeStatus, string? statusDescription, CancellationToken cancellationToken) => Task.CompletedTask;
        public override Task CloseOutputAsync(WebSocketCloseStatus closeStatus, string? statusDescription, CancellationToken cancellationToken) => Task.CompletedTask;
        public override void Dispose() { }
        public override Task SendAsync(ArraySegment<byte> buffer, WebSocketMessageType messageType, bool endOfMessage, CancellationToken cancellationToken) => Task.CompletedTask;
    }
}
