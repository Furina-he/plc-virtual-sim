using System.Buffers.Binary;
using System.Net.Sockets;
using System.Net.WebSockets;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace PlcSidecar.Protocol;

public enum SidecarFrameType : byte
{
    IoCycle = 0x01,
    HmiRegDelta = 0x02,
}

public enum PlcDriverKind
{
    SiemensPlcSim,
    SiemensS7Tcp,
    MitsubishiGxSim2,
    MitsubishiMcTcp,
    BuiltinIec,
}

public enum PlcConnectionState
{
    Configured,
    BridgeReady,
    PlcRunSynced,
    DisconnectedFrozen,
}

public static class SidecarProtocolConstants
{
    public const int SessionTokenByteLength = 32;
    public const int SessionTokenHexLength = 64;
    public const int BitPayloadBytes = 32;
    public const int AnalogChannelCount = 64;
    public const int AnalogPayloadBytes = AnalogChannelCount * 2; // 128
    public const int HmiRegisterCount = 288;
    public const int IoCycleFrameBytes = 1 + 4 + 4 + BitPayloadBytes + AnalogPayloadBytes; // 169
    public const int HmiRegDeltaHeaderBytes = 1 + 4 + 2; // 7
    public const int HmiRegDeltaEntryBytes = 4; // 2B regIndex + 2B int16 value
}

public sealed record IoCycleFrame(
    uint SessionEpoch,
    uint Tick,
    byte[] BitPayload,
    short[] AnalogPayload
);

public readonly record struct HmiRegDeltaEntry(ushort RegIndex, short Value);

public sealed record HmiRegDeltaFrame(
    uint SessionEpoch,
    IReadOnlyList<HmiRegDeltaEntry> Entries
);

public static class SidecarFrameCodec
{
    public static byte[] EncodeIoCycle(IoCycleFrame frame)
    {
        if (frame.BitPayload.Length != SidecarProtocolConstants.BitPayloadBytes)
        {
            throw new ArgumentOutOfRangeException(
                nameof(frame),
                $"BitPayload must be {SidecarProtocolConstants.BitPayloadBytes} bytes.");
        }

        if (frame.AnalogPayload.Length != SidecarProtocolConstants.AnalogChannelCount)
        {
            throw new ArgumentOutOfRangeException(
                nameof(frame),
                $"AnalogPayload must have {SidecarProtocolConstants.AnalogChannelCount} Int16 entries.");
        }

        var buffer = new byte[SidecarProtocolConstants.IoCycleFrameBytes];
        buffer[0] = (byte)SidecarFrameType.IoCycle;
        BinaryPrimitives.WriteUInt32LittleEndian(buffer.AsSpan(1, 4), frame.SessionEpoch);
        BinaryPrimitives.WriteUInt32LittleEndian(buffer.AsSpan(5, 4), frame.Tick);
        frame.BitPayload.CopyTo(buffer, 9);

        for (var i = 0; i < SidecarProtocolConstants.AnalogChannelCount; i++)
        {
            BinaryPrimitives.WriteInt16LittleEndian(
                buffer.AsSpan(41 + i * 2, 2),
                frame.AnalogPayload[i]);
        }

        return buffer;
    }

    public static IoCycleFrame DecodeIoCycle(ReadOnlySpan<byte> bytes)
    {
        if (bytes.Length != SidecarProtocolConstants.IoCycleFrameBytes)
        {
            throw new ArgumentOutOfRangeException(
                nameof(bytes),
                $"IO_CYCLE_FRAME must be {SidecarProtocolConstants.IoCycleFrameBytes} bytes, got {bytes.Length}.");
        }

        if (bytes[0] != (byte)SidecarFrameType.IoCycle)
        {
            throw new InvalidDataException($"Expected frame type 0x01, got 0x{bytes[0]:X2}.");
        }

        var sessionEpoch = BinaryPrimitives.ReadUInt32LittleEndian(bytes.Slice(1, 4));
        var tick = BinaryPrimitives.ReadUInt32LittleEndian(bytes.Slice(5, 4));
        var bitPayload = bytes.Slice(9, SidecarProtocolConstants.BitPayloadBytes).ToArray();
        var analogPayload = new short[SidecarProtocolConstants.AnalogChannelCount];

        for (var i = 0; i < SidecarProtocolConstants.AnalogChannelCount; i++)
        {
            analogPayload[i] = BinaryPrimitives.ReadInt16LittleEndian(bytes.Slice(41 + i * 2, 2));
        }

        return new IoCycleFrame(sessionEpoch, tick, bitPayload, analogPayload);
    }

    public static byte[] EncodeHmiRegDelta(HmiRegDeltaFrame frame)
    {
        var count = frame.Entries.Count;
        var buffer = new byte[
            SidecarProtocolConstants.HmiRegDeltaHeaderBytes +
            count * SidecarProtocolConstants.HmiRegDeltaEntryBytes];

        buffer[0] = (byte)SidecarFrameType.HmiRegDelta;
        BinaryPrimitives.WriteUInt32LittleEndian(buffer.AsSpan(1, 4), frame.SessionEpoch);
        BinaryPrimitives.WriteUInt16LittleEndian(buffer.AsSpan(5, 2), checked((ushort)count));

        for (var i = 0; i < count; i++)
        {
            var entry = frame.Entries[i];
            if (entry.RegIndex >= SidecarProtocolConstants.HmiRegisterCount)
            {
                throw new ArgumentOutOfRangeException(
                    nameof(frame),
                    $"HMI register index {entry.RegIndex} exceeds {SidecarProtocolConstants.HmiRegisterCount - 1}.");
            }

            var offset = SidecarProtocolConstants.HmiRegDeltaHeaderBytes + i * SidecarProtocolConstants.HmiRegDeltaEntryBytes;
            BinaryPrimitives.WriteUInt16LittleEndian(buffer.AsSpan(offset, 2), entry.RegIndex);
            BinaryPrimitives.WriteInt16LittleEndian(buffer.AsSpan(offset + 2, 2), entry.Value);
        }

        return buffer;
    }

    public static HmiRegDeltaFrame DecodeHmiRegDelta(ReadOnlySpan<byte> bytes)
    {
        if (bytes.Length < SidecarProtocolConstants.HmiRegDeltaHeaderBytes)
        {
            throw new ArgumentOutOfRangeException(nameof(bytes), "HMI_REG_DELTA_FRAME header truncated.");
        }

        if (bytes[0] != (byte)SidecarFrameType.HmiRegDelta)
        {
            throw new InvalidDataException($"Expected frame type 0x02, got 0x{bytes[0]:X2}.");
        }

        var sessionEpoch = BinaryPrimitives.ReadUInt32LittleEndian(bytes.Slice(1, 4));
        var count = BinaryPrimitives.ReadUInt16LittleEndian(bytes.Slice(5, 2));
        var expectedLength =
            SidecarProtocolConstants.HmiRegDeltaHeaderBytes +
            count * SidecarProtocolConstants.HmiRegDeltaEntryBytes;

        if (bytes.Length != expectedLength)
        {
            throw new InvalidDataException(
                $"Invalid HMI_REG_DELTA_FRAME length: expected {expectedLength}, got {bytes.Length}.");
        }

        var entries = new List<HmiRegDeltaEntry>(count);
        for (var i = 0; i < count; i++)
        {
            var offset = SidecarProtocolConstants.HmiRegDeltaHeaderBytes + i * SidecarProtocolConstants.HmiRegDeltaEntryBytes;
            var regIndex = BinaryPrimitives.ReadUInt16LittleEndian(bytes.Slice(offset, 2));
            if (regIndex >= SidecarProtocolConstants.HmiRegisterCount)
            {
                throw new ArgumentOutOfRangeException(
                    nameof(bytes),
                    $"Decoded HMI register index {regIndex} exceeds {SidecarProtocolConstants.HmiRegisterCount - 1}.");
            }

            var value = BinaryPrimitives.ReadInt16LittleEndian(bytes.Slice(offset + 2, 2));
            entries.Add(new HmiRegDeltaEntry(regIndex, value));
        }

        return new HmiRegDeltaFrame(sessionEpoch, entries);
    }
}

public static class SessionTokenAuth
{
    public static bool IsValidHexFormat(string? tokenHex)
    {
        if (string.IsNullOrEmpty(tokenHex) || tokenHex.Length != SidecarProtocolConstants.SessionTokenHexLength)
        {
            return false;
        }

        foreach (var ch in tokenHex)
        {
            var isHex = (ch >= '0' && ch <= '9') || (ch >= 'a' && ch <= 'f') || (ch >= 'A' && ch <= 'F');
            if (!isHex) return false;
        }

        return true;
    }

    public static bool ConstantTimeEquals(string expectedHex, string? providedHex)
    {
        if (!IsValidHexFormat(expectedHex) || !IsValidHexFormat(providedHex))
        {
            return false;
        }

        var expectedBytes = Encoding.ASCII.GetBytes(expectedHex.ToLowerInvariant());
        var providedBytes = Encoding.ASCII.GetBytes(providedHex!.ToLowerInvariant());
        return CryptographicOperations.FixedTimeEquals(expectedBytes, providedBytes);
    }
}

public static class SidecarDiagnosticCodes
{
    public const string Ok = "ok";
    public const string UnauthorizedToken = "unauthorized_token";
    public const string Port102Occupied = "port_102_occupied";
    public const string MxComponentMissing = "mx_component_missing";
    public const string Mx86SidecarRequired = "mx86_sidecar_required";
    public const string PlcSimAdvMissing = "plcsim_adv_missing";
    public const string NetToPlcSimRequired = "nettoplcsim_required";
    public const string PlcCpuStopped = "plc_cpu_stopped";
    public const string PlcNotReachable = "plc_not_reachable";
    public const string ConnectionFailed = "connection_failed";
    public const string DriverNotSupportedOnArch = "driver_not_supported_on_arch";
    public const string WatchdogTimeoutFrozen = "watchdog_timeout_frozen";
    public const string LivePlcHardwareForbiddenInTestMode = "live_plc_hardware_forbidden_in_test_mode";
}

public sealed record SidecarIoMappingRule(
    string PortId,
    string Kind,
    int UpiChannel,
    string PlcAddress,
    int? FrameSlot = null
);

public sealed record SidecarHmiBindingRule(
    ushort RegIndex,
    string PlcAddress
);

public sealed record SidecarHandshakeConfig(
    string Driver,
    uint SessionEpoch,
    string? Host = null,
    int? Port = null,
    int? Rack = null,
    int? Slot = null,
    int? LogicalStationNumber = null,
    int CycleIntervalMs = 20,
    bool? CpuRunning = null,
    string? PlcsimVariant = null,
    string? McProtocol = null,
    IReadOnlyList<SidecarIoMappingRule>? IoMappings = null,
    IReadOnlyList<SidecarHmiBindingRule>? HmiBindings = null
);

public sealed record SidecarMockControlCommand(
    string Type,
    bool? CpuRunning = null,
    string? MockPreset = null,
    IReadOnlyList<HmiRegDeltaEntry>? HmiWrites = null
);

public static class PlcDriverKindParser
{
    public static bool TryParse(string? raw, out PlcDriverKind kind)
    {
        switch (raw?.Trim().ToUpperInvariant())
        {
            case "SIEMENS_PLCSIM":
                kind = PlcDriverKind.SiemensPlcSim;
                return true;
            case "SIEMENS_S7_TCP":
                kind = PlcDriverKind.SiemensS7Tcp;
                return true;
            case "MITSUBISHI_GX_SIM2":
                kind = PlcDriverKind.MitsubishiGxSim2;
                return true;
            case "MITSUBISHI_MC_TCP":
                kind = PlcDriverKind.MitsubishiMcTcp;
                return true;
            case "BUILTIN_IEC":
                kind = PlcDriverKind.BuiltinIec;
                return true;
            default:
                kind = PlcDriverKind.BuiltinIec;
                return false;
        }
    }
}

public sealed record SidecarConnectionEvent(
    uint SessionEpoch,
    PlcConnectionState State,
    string Code,
    string? Detail = null,
    bool? RequiresAdminForPortRelease = null
);

public static class SidecarJson
{
    public static readonly JsonSerializerOptions Options = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
        Converters = { new JsonStringEnumConverter() },
    };
}

public sealed record WebSocketFrameMessage(WebSocketMessageType MessageType, byte[] Payload);

public static class SidecarWebSocketFraming
{
    public const int DefaultMaxPayloadBytes = 65_536;

    /// <summary>
    /// Reads a complete WebSocket message across arbitrary transport fragments
    /// until EndOfMessage is true, enforcing an upper payload cap.
    /// </summary>
    public static async Task<WebSocketFrameMessage> ReceiveFullMessageAsync(
        WebSocket ws,
        int maxPayloadBytes = DefaultMaxPayloadBytes,
        CancellationToken cancellationToken = default)
    {
        var chunk = new byte[4096];
        using var ms = new MemoryStream();
        WebSocketReceiveResult result;
        do
        {
            result = await ws.ReceiveAsync(chunk, cancellationToken);
            if (result.MessageType == WebSocketMessageType.Close)
            {
                return new WebSocketFrameMessage(WebSocketMessageType.Close, []);
            }

            if (ms.Length + result.Count > maxPayloadBytes)
            {
                throw new InvalidDataException(
                    $"WebSocket message exceeded max allowed size of {maxPayloadBytes} bytes.");
            }

            if (result.Count > 0)
            {
                ms.Write(chunk, 0, result.Count);
            }
        }
        while (!result.EndOfMessage);

        return new WebSocketFrameMessage(result.MessageType, ms.ToArray());
    }
}

public static class HardwareIsolationGuard
{
    /// <summary>
    /// Detects test / mock process environments where live TCP 102 / SLMP / host COM
    /// connections must never be opened.
    /// </summary>
    public static bool IsTestOrMockEnvironment(string[]? args = null)
    {
        if (args is not null && args.Any(a => string.Equals(a, "--mock", StringComparison.OrdinalIgnoreCase)))
        {
            return true;
        }

        var simMode = Environment.GetEnvironmentVariable("PLC_SIM_MODE");
        if (string.Equals(simMode, "mock", StringComparison.OrdinalIgnoreCase))
        {
            return true;
        }

        var nodeEnv = Environment.GetEnvironmentVariable("NODE_ENV");
        if (string.Equals(nodeEnv, "test", StringComparison.OrdinalIgnoreCase))
        {
            return true;
        }

        var dotnetMock = Environment.GetEnvironmentVariable("DOTNET_PLC_MOCK");
        return string.Equals(dotnetMock, "1", StringComparison.OrdinalIgnoreCase)
            || string.Equals(dotnetMock, "true", StringComparison.OrdinalIgnoreCase);
    }

    /// <summary>
    /// Enforces repository safety rule: automated tests must never open live TCP 102/SLMP
    /// sockets or activate host COM drivers (MX Component / S7ProSim).
    /// </summary>
    public static void EnsureHardwareAllowed(bool isTestMode, PlcDriverKind driver)
    {
        if (isTestMode && driver != PlcDriverKind.BuiltinIec)
        {
            throw new InvalidOperationException(SidecarDiagnosticCodes.LivePlcHardwareForbiddenInTestMode);
        }
    }
}

public static class SidecarDetailFormatter
{
    public static string Sanitize(string? raw, int maxLen = 160)
    {
        if (string.IsNullOrWhiteSpace(raw)) return string.Empty;
        var flat = raw.Replace('\r', ' ').Replace('\n', ' ').Trim();
        return flat.Length <= maxLen ? flat : $"{flat[..maxLen]}...";
    }

    public static string FormatException(Exception ex)
    {
        var msg = Sanitize(ex.Message);
        return string.IsNullOrEmpty(msg) ? ex.GetType().Name : $"{ex.GetType().Name}: {msg}";
    }
}

public sealed record SidecarEnvProbeReport(
    string Arch,
    string ProcessArchitecture,
    string OsDescription,
    string DotnetVersion,
    bool IsElevated,
    bool IsMockEnv,
    bool PlcSimAdvancedApiFound,
    string? PlcSimAdvancedApiPath,
    bool MxComponentV5X64Registered,
    bool MxComponentV4X86Registered,
    bool? LocalhostPort102Listening,
    string TimestampIso
);

public static class SidecarEnvProbe
{
    public static string? FindPlcSimAdvancedApiPath()
    {
        if (!OperatingSystem.IsWindows()) return null;

        string[] candidateDirs =
        [
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Siemens", "Automation", "PLCSIMADV", "bin"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonProgramFiles), "Siemens", "PLCSIMADV", "API", "6.0"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonProgramFiles), "Siemens", "PLCSIMADV", "API", "7.0"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonProgramFiles), "Siemens", "PLCSIMADV", "API", "8.0"),
        ];

        foreach (var dir in candidateDirs)
        {
            var path = Path.Combine(dir, "Siemens.Simatic.Simulation.Runtime.Api.x64.dll");
            if (File.Exists(path)) return path;
        }
        return null;
    }

    public static SidecarEnvProbeReport Collect(string arch, bool isMockEnv)
    {
        var plcsimPath = FindPlcSimAdvancedApiPath();
        var mx5 = false;
        var mx4 = false;

        if (OperatingSystem.IsWindows())
        {
            mx5 = (Type.GetTypeFromProgID("ActUtlType64Lib.ActUtlType64")
                ?? Type.GetTypeFromProgID("ActUtlType64.ActUtlType64")) is not null;
            mx4 = Type.GetTypeFromProgID("ActUtlType.ActUtlType") is not null;
        }

        bool? port102Listening = null;
        if (!isMockEnv)
        {
            try
            {
                using var tcp = new TcpClient();
                var connectTask = tcp.ConnectAsync("127.0.0.1", 102);
                port102Listening = connectTask.Wait(TimeSpan.FromMilliseconds(200)) && tcp.Connected;
            }
            catch
            {
                port102Listening = false;
            }
        }

        return new SidecarEnvProbeReport(
            Arch: arch,
            ProcessArchitecture: RuntimeInformation.ProcessArchitecture.ToString(),
            OsDescription: RuntimeInformation.OSDescription,
            DotnetVersion: RuntimeInformation.FrameworkDescription,
            IsElevated: Environment.IsPrivilegedProcess,
            IsMockEnv: isMockEnv,
            PlcSimAdvancedApiFound: plcsimPath is not null,
            PlcSimAdvancedApiPath: plcsimPath,
            MxComponentV5X64Registered: mx5,
            MxComponentV4X86Registered: mx4,
            LocalhostPort102Listening: port102Listening,
            TimestampIso: DateTimeOffset.UtcNow.ToString("O"));
    }
}
