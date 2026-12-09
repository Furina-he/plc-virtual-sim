using System.Buffers.Binary;
using System.Diagnostics;
using System.Net;
using System.Net.NetworkInformation;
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
    GenericModbusTcp,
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
    public const string NetToPlcSimNonLocalHost = "nettoplcsim_non_local_host";
    public const string PlcCpuStopped = "plc_cpu_stopped";
    public const string PlcNotReachable = "plc_not_reachable";
    public const string ConnectionFailed = "connection_failed";
    public const string DriverNotSupportedOnArch = "driver_not_supported_on_arch";
    public const string TransportDisconnected = "transport_disconnected";
    public const string WatchdogTimeoutFrozen = "watchdog_timeout_frozen";
    public const string ConnectionCancelled = "connection_cancelled";
    public const string InvalidIoMapping = "invalid_io_mapping";
    public const string LivePlcHardwareForbiddenInTestMode = "live_plc_hardware_forbidden_in_test_mode";
}

public static class SidecarConnectionStages
{
    public const string SidecarStart = "sidecar_start";
    public const string BridgeCheck = "bridge_check";
    public const string PlcHandshake = "plc_handshake";
    public const string CpuStatusPoll = "cpu_status_poll";
    public const string IoCycleSync = "io_cycle_sync";
    public const string HmiSync = "hmi_sync";
    public const string Transport = "transport";
}

public static class Port102OwnerKinds
{
    public const string None = "none";
    public const string NetToPlcSim = "nettoplcsim";
    public const string S7Dos = "s7dos";
    public const string Other = "other";
    public const string Unknown = "unknown";
}

public sealed record Port102ListenerInfo(
    string LocalAddress,
    int LocalPort,
    int Pid,
    string? ProcessName,
    string Kind,
    string? ServiceHint = null
);

public sealed record Port102ProbeSummary(
    bool Listening,
    string OwnerKind,
    string? OwnerProcessName = null,
    int? OwnerPid = null,
    string? ServiceHint = null,
    bool NetToPlcSimRunning = false,
    bool PlcSimProcessRunning = false,
    IReadOnlyList<Port102ListenerInfo>? Listeners = null
);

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
    IReadOnlyList<SidecarHmiBindingRule>? HmiBindings = null,
    string? SiemensCpuModel = null,
    int? ModbusUnitId = null,
    bool? ModbusZeroBased = null,
    string? ModbusRunCoilAddress = null
);

public sealed record PlcAutoProbeCandidate(
    string Driver,
    string Label,
    int Port,
    bool Reachable,
    bool Recommended,
    string Confidence,
    string? DetectedModel,
    string Detail,
    string? SiemensCpuModel = null,
    int? Rack = null,
    int? Slot = null,
    int? ModbusUnitId = null,
    double? RttMs = null
);

public sealed record PlcAutoProbeReport(
    string Host,
    string TimestampIso,
    string? RecommendedDriver,
    bool FallbackToGenericModbus,
    string Summary,
    IReadOnlyList<PlcAutoProbeCandidate> Candidates
);

public static class PlcProbeTargetParser
{
    /// <summary>
    /// Enforces the offline LAN-only network boundary (`PRODUCT.md` §3):
    /// allows only loopback (`localhost`, `127.0.0.0/8`, `::1`), RFC 1918 private LANs
    /// (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`), link-local/ULA (`169.254.0.0/16`, `fc00::/7`, `fe80::/10`),
    /// and single-label or `.local`/`.lan`/`.internal`/`.home.arpa` intranet hostnames.
    /// Rejects public IPv4/IPv6 addresses and public internet domains.
    /// </summary>
    public static bool IsAllowedLanHost(string? rawHost)
    {
        if (string.IsNullOrWhiteSpace(rawHost)) return false;
        var host = rawHost.Trim().ToLowerInvariant();
        if (host.StartsWith('[') && host.EndsWith(']') && host.Length > 2)
        {
            host = host[1..^1];
        }
        var zoneIdx = host.IndexOf('%');
        if (zoneIdx >= 0)
        {
            host = host[..zoneIdx];
        }
        if (string.IsNullOrEmpty(host)) return false;
        if (host == "localhost") return true;

        if (IPAddress.TryParse(host, out var ip))
        {
            return IsAllowedLanIpAddress(ip);
        }

        // Reject purely numeric dotted literals that failed IPAddress.TryParse
        if (host.All(ch => char.IsAsciiDigit(ch) || ch == '.'))
        {
            return false;
        }

        // Single-label LAN hostname (e.g. `plc-lab-01`)
        if (!host.Contains('.'))
        {
            return IsValidHostLabel(host);
        }

        // Explicit local/intranet DNS suffixes only
        string[] allowedSuffixes = [".local", ".lan", ".internal", ".home.arpa"];
        foreach (var suffix in allowedSuffixes)
        {
            if (host.EndsWith(suffix, StringComparison.Ordinal) && host.Length > suffix.Length)
            {
                var prefix = host[..^suffix.Length];
                return prefix.Split('.').All(IsValidHostLabel);
            }
        }

        return false;
    }

    private static bool IsAllowedLanIpAddress(IPAddress ip)
    {
        if (ip.IsIPv4MappedToIPv6)
        {
            ip = ip.MapToIPv4();
        }

        if (ip.AddressFamily == AddressFamily.InterNetwork)
        {
            var b = ip.GetAddressBytes();
            if (b[0] == 127) return true; // 127.0.0.0/8 loopback
            if (b[0] == 10) return true; // 10.0.0.0/8 RFC 1918
            if (b[0] == 172 && b[1] >= 16 && b[1] <= 31) return true; // 172.16.0.0/12 RFC 1918
            if (b[0] == 192 && b[1] == 168) return true; // 192.168.0.0/16 RFC 1918
            if (b[0] == 169 && b[1] == 254) return true; // 169.254.0.0/16 link-local
            return false;
        }

        if (ip.AddressFamily == AddressFamily.InterNetworkV6)
        {
            if (IPAddress.IsLoopback(ip)) return true; // ::1
            if (ip.IsIPv6LinkLocal) return true; // fe80::/10
            var b = ip.GetAddressBytes();
            if ((b[0] & 0xFE) == 0xFC) return true; // fc00::/7 ULA
            return false;
        }

        return false;
    }

    private static bool IsValidHostLabel(string label)
    {
        if (label.Length is < 1 or > 63) return false;
        if (label[0] == '-' || label[^1] == '-') return false;
        foreach (var ch in label)
        {
            if (!char.IsAsciiLetterOrDigit(ch) && ch != '-') return false;
        }
        return true;
    }

    /// <summary>
    /// Parses a user-entered PLC auto-probe target accepting plain IP/hostname (`192.168.0.1`)
    /// or `host:port` (`192.168.1.10:5020`, `[::1]:5020`, including fullwidth Chinese colon `：`).
    /// Rejects empty strings, whitespace, control characters, flag prefixes (`-`), public internet hosts,
    /// or ports outside `1..65535`.
    /// </summary>
    public static bool TryParse(string? rawTarget, out string host, out int? explicitPort)
    {
        host = string.Empty;
        explicitPort = null;
        if (string.IsNullOrWhiteSpace(rawTarget))
        {
            return false;
        }

        var normalized = rawTarget.Trim().Replace('：', ':');
        if (normalized.StartsWith('-') || normalized.Any(ch => char.IsWhiteSpace(ch) || char.IsControl(ch)))
        {
            return false;
        }

        // Bracketed IPv6: `[::1]` or `[::1]:5020`
        if (normalized.StartsWith('['))
        {
            var closeIdx = normalized.IndexOf(']');
            if (closeIdx <= 1) return false;
            var ipv6Host = normalized[1..closeIdx];
            var rest = normalized[(closeIdx + 1)..];
            if (rest.Length == 0)
            {
                if (!IsAllowedLanHost(ipv6Host)) return false;
                host = ipv6Host;
                return true;
            }
            if (rest[0] != ':' || rest.Length == 1) return false;
            if (!int.TryParse(rest[1..], out var parsedPort) || parsedPort < 1 || parsedPort > 65535)
            {
                return false;
            }
            if (!IsAllowedLanHost(ipv6Host)) return false;
            host = ipv6Host;
            explicitPort = parsedPort;
            return true;
        }

        var firstColon = normalized.IndexOf(':');
        var lastColon = normalized.LastIndexOf(':');
        if (firstColon >= 0 && firstColon == lastColon)
        {
            var hostPart = normalized[..firstColon];
            var portPart = normalized[(firstColon + 1)..];
            if (string.IsNullOrEmpty(hostPart) || string.IsNullOrEmpty(portPart))
            {
                return false;
            }
            if (!int.TryParse(portPart, out var parsedPort) || parsedPort < 1 || parsedPort > 65535)
            {
                return false;
            }
            if (!IsAllowedLanHost(hostPart)) return false;
            host = hostPart;
            explicitPort = parsedPort;
            return true;
        }

        // Plain IPv4, hostname, or unbracketed IPv6
        if (!IsAllowedLanHost(normalized)) return false;
        host = normalized;
        return true;
    }
}

public static class PlcAutoProbeClassifier
{
    /// <summary>
    /// Deterministically ranks read-only PLC probe candidates:
    /// 1) Native vendor protocols (Siemens S7 / Mitsubishi MC 3E) with high/medium confidence win;
    /// 2) When no native protocol is recognized, a reachable Modbus TCP endpoint triggers
    ///    the `GENERIC_MODBUS_TCP` fallback recommendation so any Modbus-capable PLC can connect.
    /// </summary>
    public static PlcAutoProbeReport BuildReport(
        string host,
        IReadOnlyList<PlcAutoProbeCandidate> rawCandidates,
        int? explicitPort = null)
    {
        var trimmedHost = string.IsNullOrWhiteSpace(host) ? "127.0.0.1" : host.Trim();
        var nativeWinner = rawCandidates
            .Where(c => c.Reachable && c.Driver != "GENERIC_MODBUS_TCP")
            .OrderByDescending(c => c.Confidence == "high" ? 2 : c.Confidence == "medium" ? 1 : 0)
            .FirstOrDefault();

        var modbusCandidate = rawCandidates
            .FirstOrDefault(c => c.Reachable && c.Driver == "GENERIC_MODBUS_TCP");

        var fallbackToGeneric = nativeWinner is null && modbusCandidate is not null;
        var winner = nativeWinner ?? modbusCandidate;

        var finalized = rawCandidates.Select(c =>
        {
            var isWinner = winner is not null &&
                string.Equals(c.Driver, winner.Driver, StringComparison.Ordinal) &&
                c.Port == winner.Port;
            var conf = isWinner && fallbackToGeneric ? "fallback" : c.Confidence;
            return c with { Recommended = isWinner, Confidence = conf };
        }).ToList();

        string summary;
        if (nativeWinner is not null)
        {
            var modelNote = string.IsNullOrWhiteSpace(nativeWinner.DetectedModel)
                ? nativeWinner.Label
                : $"{nativeWinner.Label}（{nativeWinner.DetectedModel}）";
            summary = $"已在 {trimmedHost}:{nativeWinner.Port} 识别到 {modelNote}，建议直接套用对应驱动。";
        }
        else if (fallbackToGeneric && modbusCandidate is not null)
        {
            summary = explicitPort.HasValue
                ? $"已在自定义端口 {trimmedHost}:{modbusCandidate.Port} 探测到通用 Modbus TCP 服务，建议使用通用 Modbus TCP 兜底连接。"
                : $"未在 {trimmedHost} 识别到西门子/三菱专有协议，但检测到通用 Modbus TCP（端口 {modbusCandidate.Port}）可达，建议使用通用 Modbus TCP 兜底连接。";
        }
        else if (explicitPort.HasValue)
        {
            summary = $"未在指定端口 {trimmedHost}:{explicitPort.Value} 识别到 S7、MC 3E 或 Modbus TCP 服务；请核对端口映射与防火墙设置。";
        }
        else
        {
            summary = $"未在 {trimmedHost} 探测到常见的 S7 (102)、MC 3E (5000) 或 Modbus TCP (502) 服务；请核对网线/防火墙，或输入 IP:端口 定向识别。";
        }

        return new PlcAutoProbeReport(
            Host: trimmedHost,
            TimestampIso: DateTimeOffset.UtcNow.ToString("O"),
            RecommendedDriver: winner?.Driver,
            FallbackToGenericModbus: fallbackToGeneric,
            Summary: summary,
            Candidates: finalized);
    }
}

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
            case "GENERIC_MODBUS_TCP":
                kind = PlcDriverKind.GenericModbusTcp;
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
    bool? RequiresAdminForPortRelease = null,
    string? FailureStage = null,
    string? RawError = null,
    double? HandshakeDurationMs = null,
    Port102ProbeSummary? Port102Probe = null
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
    string TimestampIso,
    string? Port102OwnerKind = null,
    string? Port102OwnerProcessName = null,
    int? Port102OwnerPid = null,
    string? Port102ServiceHint = null,
    IReadOnlyList<Port102ListenerInfo>? Port102Listeners = null,
    bool? NetToPlcSimRunning = null,
    bool? PlcSimProcessRunning = null,
    IReadOnlyList<string>? LocalIpv4Addresses = null
);

public static class SidecarEnvProbe
{
    private const int AfInet = 2;
    private const int AfInet6 = 23;
    private const int TcpTableOwnerPidListener = 3;
    private const uint ErrorInsufficientBuffer = 122;

    [DllImport("iphlpapi.dll", SetLastError = true)]
    private static extern uint GetExtendedTcpTable(
        IntPtr pTcpTable,
        ref int dwOutBufLen,
        bool sort,
        int ipVersion,
        int tblClass,
        uint reserved);

    public static string? FindPlcSimAdvancedApiPath()
    {
        if (!OperatingSystem.IsWindows()) return null;

        var customEnvPath = Environment.GetEnvironmentVariable("PLCSIMADV_API_PATH")?.Trim();
        if (!string.IsNullOrEmpty(customEnvPath) && File.Exists(customEnvPath))
        {
            return customEnvPath;
        }

        var programFiles = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
        var commonProgramFiles = Environment.GetFolderPath(Environment.SpecialFolder.CommonProgramFiles);
        string[] candidateDirs =
        [
            Path.Combine(programFiles, "Siemens", "Automation", "PLCSIMADV", "bin"),
            Path.Combine(commonProgramFiles, "Siemens", "PLCSIMADV", "API", "4.0"),
            Path.Combine(commonProgramFiles, "Siemens", "PLCSIMADV", "API", "5.0"),
            Path.Combine(commonProgramFiles, "Siemens", "PLCSIMADV", "API", "6.0"),
            Path.Combine(commonProgramFiles, "Siemens", "PLCSIMADV", "API", "7.0"),
            Path.Combine(commonProgramFiles, "Siemens", "PLCSIMADV", "API", "8.0"),
            Path.Combine(commonProgramFiles, "Siemens", "PLCSIMADV", "API", "9.0"),
        ];

        foreach (var dir in candidateDirs)
        {
            var path = Path.Combine(dir, "Siemens.Simatic.Simulation.Runtime.Api.x64.dll");
            if (File.Exists(path)) return path;
        }
        return null;
    }

    public static (string Kind, string? ServiceHint) ClassifyPort102Process(string? processName)
    {
        if (string.IsNullOrWhiteSpace(processName))
        {
            return (Port102OwnerKinds.Unknown, null);
        }

        var normalized = processName.Trim();
        if (normalized.EndsWith(".exe", StringComparison.OrdinalIgnoreCase))
        {
            normalized = normalized[..^4];
        }
        var lower = normalized.ToLowerInvariant();

        if (lower.Contains("nettoplcsim", StringComparison.Ordinal))
        {
            return (Port102OwnerKinds.NetToPlcSim, "NetToPLCSim 仿真转发");
        }

        if (lower.StartsWith("s7oiehs", StringComparison.Ordinal) ||
            lower.Contains("s7dos", StringComparison.Ordinal))
        {
            return (Port102OwnerKinds.S7Dos, "S7DOS Help Service");
        }

        return (Port102OwnerKinds.Other, null);
    }

    public static bool IsNetToPlcSimProcessName(string? processName)
    {
        return !string.IsNullOrWhiteSpace(processName)
            && processName.Contains("nettoplcsim", StringComparison.OrdinalIgnoreCase);
    }

    public static bool IsPlcSimProcessName(string? processName)
    {
        if (string.IsNullOrWhiteSpace(processName)) return false;
        return processName.Contains("plcsim", StringComparison.OrdinalIgnoreCase)
            && !processName.Contains("nettoplcsim", StringComparison.OrdinalIgnoreCase)
            || processName.Contains("s7epatsx", StringComparison.OrdinalIgnoreCase);
    }

    public static bool IsLocalHostAddress(string? host, IEnumerable<string>? localIpv4Addresses = null)
    {
        if (string.IsNullOrWhiteSpace(host)) return false;
        var trimmed = host.Trim();
        if (string.Equals(trimmed, "localhost", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(trimmed, "127.0.0.1", StringComparison.Ordinal) ||
            string.Equals(trimmed, "::1", StringComparison.Ordinal) ||
            string.Equals(trimmed, "0.0.0.0", StringComparison.Ordinal))
        {
            return true;
        }

        if (IPAddress.TryParse(trimmed, out var ip))
        {
            if (IPAddress.IsLoopback(ip))
            {
                return true;
            }
            var canonical = ip.ToString();
            if (localIpv4Addresses is not null)
            {
                foreach (var localIp in localIpv4Addresses)
                {
                    if (string.Equals(localIp?.Trim(), canonical, StringComparison.OrdinalIgnoreCase))
                    {
                        return true;
                    }
                }
            }
        }

        return false;
    }

    public static IReadOnlyList<string> GetLocalIpv4Addresses()
    {
        var result = new List<string> { "127.0.0.1" };
        try
        {
            foreach (var nic in NetworkInterface.GetAllNetworkInterfaces())
            {
                if (nic.OperationalStatus != OperationalStatus.Up) continue;
                var props = nic.GetIPProperties();
                foreach (var uni in props.UnicastAddresses)
                {
                    if (uni.Address.AddressFamily != AddressFamily.InterNetwork) continue;
                    var addr = uni.Address.ToString();
                    if (!result.Contains(addr, StringComparer.Ordinal))
                    {
                        result.Add(addr);
                    }
                }
            }
        }
        catch
        {
            // keep loopback fallback
        }
        return result;
    }

    public static Port102ProbeSummary BuildPort102Summary(
        string targetHost,
        IReadOnlyList<Port102ListenerInfo> listeners,
        bool netToPlcSimRunning,
        bool plcSimProcessRunning,
        bool? tcpConnectFallback = null)
    {
        var normalizedTarget = string.Equals(targetHost.Trim(), "localhost", StringComparison.OrdinalIgnoreCase)
            ? "127.0.0.1"
            : targetHost.Trim();

        Port102ListenerInfo? exactMatch = null;
        Port102ListenerInfo? wildcardMatch = null;

        foreach (var item in listeners)
        {
            if (string.Equals(item.LocalAddress, normalizedTarget, StringComparison.OrdinalIgnoreCase))
            {
                if (exactMatch is null || item.Kind == Port102OwnerKinds.NetToPlcSim)
                {
                    exactMatch = item;
                }
            }
            else if (item.LocalAddress is "0.0.0.0" or "::")
            {
                if (wildcardMatch is null || item.Kind == Port102OwnerKinds.NetToPlcSim)
                {
                    wildcardMatch = item;
                }
            }
        }

        var matched = exactMatch ?? wildcardMatch;
        if (matched is not null)
        {
            return new Port102ProbeSummary(
                Listening: true,
                OwnerKind: matched.Kind,
                OwnerProcessName: matched.ProcessName,
                OwnerPid: matched.Pid,
                ServiceHint: matched.ServiceHint,
                NetToPlcSimRunning: netToPlcSimRunning,
                PlcSimProcessRunning: plcSimProcessRunning,
                Listeners: listeners);
        }

        if (tcpConnectFallback == true)
        {
            return new Port102ProbeSummary(
                Listening: true,
                OwnerKind: Port102OwnerKinds.Unknown,
                OwnerProcessName: null,
                OwnerPid: null,
                ServiceHint: null,
                NetToPlcSimRunning: netToPlcSimRunning,
                PlcSimProcessRunning: plcSimProcessRunning,
                Listeners: listeners);
        }

        return new Port102ProbeSummary(
            Listening: false,
            OwnerKind: Port102OwnerKinds.None,
            OwnerProcessName: null,
            OwnerPid: null,
            ServiceHint: null,
            NetToPlcSimRunning: netToPlcSimRunning,
            PlcSimProcessRunning: plcSimProcessRunning,
            Listeners: listeners);
    }

    /// <summary>
    /// Pure decision gate for Siemens S7-1200 (G1) · NetToPLCSim pre-handshake verification.
    /// Returns null when the bridge check passes and S7 TCP handshake may proceed;
    /// otherwise returns an explicit diagnostic event identifying non-local IP misconfiguration,
    /// S7DOS port 102 occupation, or missing NetToPLCSim listener.
    /// </summary>
    public static SidecarConnectionEvent? EvaluateSiemensG1Precheck(
        uint sessionEpoch,
        string host,
        int port,
        bool isAdmin,
        IReadOnlyList<string> localIpv4Addresses,
        Port102ProbeSummary port102Probe)
    {
        var trimmedHost = string.IsNullOrWhiteSpace(host) ? "127.0.0.1" : host.Trim();
        var activeNetToListener = port102Probe.Listeners?
            .FirstOrDefault(l => l.Kind == Port102OwnerKinds.NetToPlcSim);

        if (!IsLocalHostAddress(trimmedHost, localIpv4Addresses))
        {
            var extraParts = new List<string>
            {
                $"当前填写的 {trimmedHost} 不是本机监听地址（仿真 CPU 内部 IP 应填在 NetToPLCSim 的 Plcsim IP 中，本软件应填 127.0.0.1 或本机监听网卡 IP）",
            };
            if (activeNetToListener is not null)
            {
                extraParts.Add($"检测到本机 NetToPLCSim 正在监听 {activeNetToListener.LocalAddress}:{activeNetToListener.LocalPort}");
            }
            else if (port102Probe.OwnerKind == Port102OwnerKinds.S7Dos)
            {
                extraParts.Add(
                    $"且本机 102 端口正由 {port102Probe.OwnerProcessName ?? "s7oiehsx64"} (PID {port102Probe.OwnerPid}, S7DOS Help Service) 占用，未发现 NetToPLCSim 监听");
            }
            else if (!port102Probe.NetToPlcSimRunning)
            {
                extraParts.Add("且当前未发现 NetToPLCSim 进程在运行");
            }

            return new SidecarConnectionEvent(
                SessionEpoch: sessionEpoch,
                State: PlcConnectionState.Configured,
                Code: SidecarDiagnosticCodes.NetToPlcSimNonLocalHost,
                Detail: string.Join("；", extraParts),
                RequiresAdminForPortRelease: port102Probe.OwnerKind == Port102OwnerKinds.S7Dos && !isAdmin,
                FailureStage: SidecarConnectionStages.BridgeCheck,
                RawError: $"non_local_g1_host:{trimmedHost}",
                Port102Probe: port102Probe);
        }

        if (port == 102)
        {
            if (port102Probe.OwnerKind == Port102OwnerKinds.S7Dos)
            {
                var procLabel = port102Probe.OwnerProcessName ?? "s7oiehsx64";
                var pidText = port102Probe.OwnerPid.HasValue ? $"PID {port102Probe.OwnerPid.Value}" : "未知 PID";
                return new SidecarConnectionEvent(
                    SessionEpoch: sessionEpoch,
                    State: PlcConnectionState.Configured,
                    Code: SidecarDiagnosticCodes.Port102Occupied,
                    Detail: $"本机 {trimmedHost}:102 正由 {procLabel}（{pidText}，S7DOS Help Service）监听，而非 NetToPLCSim",
                    RequiresAdminForPortRelease: !isAdmin,
                    FailureStage: SidecarConnectionStages.BridgeCheck,
                    RawError: $"port_102_owned_by_s7dos:{procLabel}(pid={port102Probe.OwnerPid?.ToString() ?? "unknown"})",
                    Port102Probe: port102Probe);
            }

            if (port102Probe.OwnerKind == Port102OwnerKinds.Other)
            {
                var procLabel = port102Probe.OwnerProcessName ?? "unknown";
                var pidText = port102Probe.OwnerPid.HasValue ? $"PID {port102Probe.OwnerPid.Value}" : "未知 PID";
                return new SidecarConnectionEvent(
                    SessionEpoch: sessionEpoch,
                    State: PlcConnectionState.Configured,
                    Code: SidecarDiagnosticCodes.Port102Occupied,
                    Detail: $"本机 {trimmedHost}:102 正被其他进程 {procLabel}（{pidText}）占用，而非 NetToPLCSim",
                    RequiresAdminForPortRelease: !isAdmin,
                    FailureStage: SidecarConnectionStages.BridgeCheck,
                    RawError: $"port_102_owned_by_other:{procLabel}(pid={port102Probe.OwnerPid?.ToString() ?? "unknown"})",
                    Port102Probe: port102Probe);
            }

            if (!port102Probe.Listening)
            {
                string detail;
                if (activeNetToListener is not null)
                {
                    detail = $"未在 {trimmedHost}:102 检测到监听，但 NetToPLCSim 正在监听 {activeNetToListener.LocalAddress}:102，请将本软件监听地址改为 {activeNetToListener.LocalAddress} 或在 NetToPLCSim 中改绑 {trimmedHost}";
                }
                else if (port102Probe.NetToPlcSimRunning)
                {
                    detail = $"已检测到 NetToPLCSim 进程，但 {trimmedHost}:102 尚未开始监听，请在 NetToPLCSim 中点击 Start Server 后重试";
                }
                else
                {
                    var plcsimNote = port102Probe.PlcSimProcessRunning
                        ? "（已检测到 S7-PLCSIM 运行中，仍需启动 NetToPLCSim 转发至 102 端口）"
                        : "（未检测到 NetToPLCSim 进程在运行）";
                    detail = $"未在 {trimmedHost}:102 检测到 NetToPLCSim 监听{plcsimNote}";
                }

                return new SidecarConnectionEvent(
                    SessionEpoch: sessionEpoch,
                    State: PlcConnectionState.Configured,
                    Code: SidecarDiagnosticCodes.NetToPlcSimRequired,
                    Detail: detail,
                    RequiresAdminForPortRelease: false,
                    FailureStage: SidecarConnectionStages.BridgeCheck,
                    RawError: $"port_102_not_listening:{trimmedHost}:102",
                    Port102Probe: port102Probe);
            }
        }

        return null;
    }

    public static Port102ProbeSummary InspectPort102(string targetHost = "127.0.0.1")
    {
        var pidToName = new Dictionary<int, string>();
        var netToPlcSimRunning = false;
        var plcSimProcessRunning = false;

        try
        {
            var procs = Process.GetProcesses();
            foreach (var proc in procs)
            {
                try
                {
                    var name = proc.ProcessName;
                    if (!string.IsNullOrWhiteSpace(name))
                    {
                        pidToName[proc.Id] = name;
                        if (IsNetToPlcSimProcessName(name)) netToPlcSimRunning = true;
                        if (IsPlcSimProcessName(name)) plcSimProcessRunning = true;
                    }
                }
                catch
                {
                    // ignore inaccessible or exited process
                }
                finally
                {
                    proc.Dispose();
                }
            }
        }
        catch
        {
            // ignore process enumeration errors
        }

        var listeners = new List<Port102ListenerInfo>();
        var tableQueried = false;
        if (OperatingSystem.IsWindows())
        {
            var v4Ok = CollectWindowsPort102Listeners(AfInet, pidToName, listeners);
            var v6Ok = CollectWindowsPort102Listeners(AfInet6, pidToName, listeners);
            tableQueried = v4Ok || v6Ok;
        }

        bool? tcpFallback = null;
        if (!tableQueried && IsLocalHostAddress(targetHost))
        {
            tcpFallback = ProbeTcpPort102Reachable(targetHost);
        }

        return BuildPort102Summary(
            targetHost,
            listeners,
            netToPlcSimRunning,
            plcSimProcessRunning,
            tcpFallback);
    }

    private static bool ProbeTcpPort102Reachable(string host)
    {
        try
        {
            var connectHost = string.IsNullOrWhiteSpace(host) ? "127.0.0.1" : host.Trim();
            using var tcp = new TcpClient();
            var connectTask = tcp.ConnectAsync(connectHost, 102);
            return connectTask.Wait(TimeSpan.FromMilliseconds(200)) && tcp.Connected;
        }
        catch
        {
            return false;
        }
    }

    private static bool CollectWindowsPort102Listeners(
        int ipVersion,
        Dictionary<int, string> pidToName,
        List<Port102ListenerInfo> output)
    {
        try
        {
            var bufferSize = 0;
            var res = GetExtendedTcpTable(IntPtr.Zero, ref bufferSize, true, ipVersion, TcpTableOwnerPidListener, 0);
            if (res != ErrorInsufficientBuffer || bufferSize <= 0)
            {
                return false;
            }

            for (var attempt = 0; attempt < 2; attempt++)
            {
                var buffer = Marshal.AllocHGlobal(bufferSize);
                try
                {
                    res = GetExtendedTcpTable(buffer, ref bufferSize, true, ipVersion, TcpTableOwnerPidListener, 0);
                    if (res == ErrorInsufficientBuffer)
                    {
                        continue;
                    }
                    if (res != 0)
                    {
                        return false;
                    }

                    var rowCount = Marshal.ReadInt32(buffer, 0);
                    var offset = 4;

                    if (ipVersion == AfInet)
                    {
                        const int rowSize = 24;
                        for (var i = 0; i < rowCount && offset + rowSize <= bufferSize; i++, offset += rowSize)
                        {
                            var localAddrRaw = (uint)Marshal.ReadInt32(buffer, offset + 4);
                            var localPortRaw = (uint)Marshal.ReadInt32(buffer, offset + 8);
                            var owningPid = Marshal.ReadInt32(buffer, offset + 20);
                            var localPort = (int)(((localPortRaw & 0xFF) << 8) | ((localPortRaw >> 8) & 0xFF));
                            if (localPort != 102) continue;

                            var localAddr = new IPAddress(BitConverter.GetBytes(localAddrRaw)).ToString();
                            var procName = ResolveProcessName(owningPid, pidToName);
                            var (kind, serviceHint) = ClassifyPort102Process(procName);
                            output.Add(new Port102ListenerInfo(localAddr, localPort, owningPid, procName, kind, serviceHint));
                        }
                    }
                    else if (ipVersion == AfInet6)
                    {
                        const int rowSize = 56;
                        var addrBytes = new byte[16];
                        for (var i = 0; i < rowCount && offset + rowSize <= bufferSize; i++, offset += rowSize)
                        {
                            Marshal.Copy(IntPtr.Add(buffer, offset), addrBytes, 0, 16);
                            var localPortRaw = (uint)Marshal.ReadInt32(buffer, offset + 20);
                            var owningPid = Marshal.ReadInt32(buffer, offset + 52);
                            var localPort = (int)(((localPortRaw & 0xFF) << 8) | ((localPortRaw >> 8) & 0xFF));
                            if (localPort != 102) continue;

                            var localAddr = new IPAddress(addrBytes).ToString();
                            var procName = ResolveProcessName(owningPid, pidToName);
                            var (kind, serviceHint) = ClassifyPort102Process(procName);
                            output.Add(new Port102ListenerInfo(localAddr, localPort, owningPid, procName, kind, serviceHint));
                        }
                    }
                    return true;
                }
                finally
                {
                    Marshal.FreeHGlobal(buffer);
                }
            }
            return false;
        }
        catch
        {
            // non-fatal; caller falls back gracefully
            return false;
        }
    }

    private static string? ResolveProcessName(int pid, Dictionary<int, string> pidToName)
    {
        if (pid <= 0) return null;
        if (pidToName.TryGetValue(pid, out var cached))
        {
            return cached;
        }
        try
        {
            using var proc = Process.GetProcessById(pid);
            var name = proc.ProcessName;
            if (!string.IsNullOrWhiteSpace(name))
            {
                pidToName[pid] = name;
                return name;
            }
        }
        catch
        {
            // ignore exited or protected process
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
        Port102ProbeSummary? port102Summary = null;
        IReadOnlyList<string>? localIpv4 = null;

        if (!isMockEnv)
        {
            localIpv4 = GetLocalIpv4Addresses();
            port102Summary = InspectPort102("127.0.0.1");
            port102Listening = port102Summary.Listening;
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
            TimestampIso: DateTimeOffset.UtcNow.ToString("O"),
            Port102OwnerKind: port102Summary?.OwnerKind,
            Port102OwnerProcessName: port102Summary?.OwnerProcessName,
            Port102OwnerPid: port102Summary?.OwnerPid,
            Port102ServiceHint: port102Summary?.ServiceHint,
            Port102Listeners: port102Summary?.Listeners,
            NetToPlcSimRunning: port102Summary?.NetToPlcSimRunning,
            PlcSimProcessRunning: port102Summary?.PlcSimProcessRunning,
            LocalIpv4Addresses: localIpv4);
    }
}
