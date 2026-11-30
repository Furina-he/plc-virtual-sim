using System.Buffers.Binary;
using System.Security.Cryptography;
using System.Text;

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

public static class HardwareIsolationGuard
{
    /// <summary>
    /// Enforces repository safety rule: automated tests must never open live TCP 102/SLMP
    /// sockets or activate host COM drivers (MX Component / S7ProSim).
    /// </summary>
    public static void EnsureHardwareAllowed(bool isTestMode, PlcDriverKind driver)
    {
        if (isTestMode && driver != PlcDriverKind.BuiltinIec)
        {
            throw new InvalidOperationException("live_plc_hardware_forbidden_in_test_mode");
        }
    }
}
