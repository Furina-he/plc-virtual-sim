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
