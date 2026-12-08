using System.Text.RegularExpressions;

namespace PlcSidecar.Protocol;

public enum PlcAddressBrand
{
    Siemens,
    Mitsubishi,
}

public sealed record ParsedPlcAddress(
    PlcAddressBrand Brand,
    string Canonical,
    string Area,
    bool IsBit,
    int ByteOrIndex,
    int BitIndex,
    int DbNumber,
    int FlatBitSlot
);

/// <summary>
/// C# mirror of packages/core/src/io/address-parser.ts for Sidecar address routing.
/// Enforces Siemens bit 0..7 and Mitsubishi FX octal X/Y + decimal M/D rules.
/// </summary>
public static partial class SidecarPlcAddressParser
{
    [GeneratedRegex(@"^%?(I|Q|M)(\d+)\.(\d+)$", RegexOptions.Compiled)]
    private static partial Regex SiemensBitRegex();

    [GeneratedRegex(@"^%?(IW|QW|MW)(\d+)$", RegexOptions.Compiled)]
    private static partial Regex SiemensWordRegex();

    [GeneratedRegex(@"^DB(\d+)\.DB(X|W)(\d+)(?:\.(\d+))?$", RegexOptions.Compiled)]
    private static partial Regex SiemensDbRegex();

    [GeneratedRegex(@"^(X|Y)([0-7]{1,3})$", RegexOptions.Compiled)]
    private static partial Regex MitsubishiOctalRegex();

    [GeneratedRegex(@"^(M|D)(\d+)$", RegexOptions.Compiled)]
    private static partial Regex MitsubishiDecimalRegex();

    public static bool TryParse(PlcAddressBrand brand, string? raw, out ParsedPlcAddress? address)
    {
        address = null;
        if (string.IsNullOrWhiteSpace(raw)) return false;

        var normalized = raw.Trim().ToUpperInvariant();
        if (brand == PlcAddressBrand.Siemens)
        {
            var bitMatch = SiemensBitRegex().Match(normalized);
            if (bitMatch.Success)
            {
                var area = bitMatch.Groups[1].Value;
                var byteOffset = int.Parse(bitMatch.Groups[2].Value);
                var bitIndex = int.Parse(bitMatch.Groups[3].Value);
                if (bitIndex > 7) return false;
                address = new ParsedPlcAddress(
                    Brand: brand,
                    Canonical: $"{area}{byteOffset}.{bitIndex}",
                    Area: area,
                    IsBit: true,
                    ByteOrIndex: byteOffset,
                    BitIndex: bitIndex,
                    DbNumber: 0,
                    FlatBitSlot: byteOffset * 8 + bitIndex);
                return true;
            }

            var wordMatch = SiemensWordRegex().Match(normalized);
            if (wordMatch.Success)
            {
                var area = wordMatch.Groups[1].Value;
                var byteOffset = int.Parse(wordMatch.Groups[2].Value);
                address = new ParsedPlcAddress(
                    Brand: brand,
                    Canonical: $"{area}{byteOffset}",
                    Area: area,
                    IsBit: false,
                    ByteOrIndex: byteOffset,
                    BitIndex: 0,
                    DbNumber: 0,
                    FlatBitSlot: -1);
                return true;
            }

            var dbMatch = SiemensDbRegex().Match(normalized);
            if (dbMatch.Success)
            {
                var dbNum = int.Parse(dbMatch.Groups[1].Value);
                var kind = dbMatch.Groups[2].Value;
                var byteOffset = int.Parse(dbMatch.Groups[3].Value);
                if (kind == "X")
                {
                    if (!dbMatch.Groups[4].Success) return false;
                    var bitIndex = int.Parse(dbMatch.Groups[4].Value);
                    if (bitIndex > 7) return false;
                    address = new ParsedPlcAddress(
                        Brand: brand,
                        Canonical: $"DB{dbNum}.DBX{byteOffset}.{bitIndex}",
                        Area: "DBX",
                        IsBit: true,
                        ByteOrIndex: byteOffset,
                        BitIndex: bitIndex,
                        DbNumber: dbNum,
                        FlatBitSlot: byteOffset * 8 + bitIndex);
                    return true;
                }

                if (dbMatch.Groups[4].Success) return false;
                address = new ParsedPlcAddress(
                    Brand: brand,
                    Canonical: $"DB{dbNum}.DBW{byteOffset}",
                    Area: "DBW",
                    IsBit: false,
                    ByteOrIndex: byteOffset,
                    BitIndex: 0,
                    DbNumber: dbNum,
                    FlatBitSlot: -1);
                return true;
            }

            return false;
        }

        // Mitsubishi FX / MC
        var octalMatch = MitsubishiOctalRegex().Match(normalized);
        if (octalMatch.Success)
        {
            var area = octalMatch.Groups[1].Value;
            var bitOffset = Convert.ToInt32(octalMatch.Groups[2].Value, 8);
            address = new ParsedPlcAddress(
                Brand: brand,
                Canonical: $"{area}{Convert.ToString(bitOffset, 8).PadLeft(3, '0')}",
                Area: area,
                IsBit: true,
                ByteOrIndex: bitOffset,
                BitIndex: 0,
                DbNumber: 0,
                FlatBitSlot: bitOffset);
            return true;
        }

        var decMatch = MitsubishiDecimalRegex().Match(normalized);
        if (decMatch.Success)
        {
            var area = decMatch.Groups[1].Value;
            var index = int.Parse(decMatch.Groups[2].Value);
            var isBit = area == "M";
            address = new ParsedPlcAddress(
                Brand: brand,
                Canonical: $"{area}{index}",
                Area: area,
                IsBit: isBit,
                ByteOrIndex: index,
                BitIndex: 0,
                DbNumber: 0,
                FlatBitSlot: isBit ? index : -1);
            return true;
        }

        return false;
    }

    /// <summary>
    /// Exact C# mirror of `packages/core/src/io/address-parser.ts:resolvePlcAddressAnalogSlot`.
    /// Ensures Siemens physical-PLC offset addresses (e.g., IW96 -> slot 16) and Mitsubishi D
    /// registers (D100 -> 0, D200 -> 0) address the identical Int16 slot inside the 128B AI/AO payload.
    /// </summary>
    public static bool TryResolveAnalogSlot(ParsedPlcAddress parsed, string direction, out int slot)
    {
        slot = -1;
        if (parsed.IsBit) return false;
        var dir = direction.Trim().ToUpperInvariant();

        if (parsed.Brand == PlcAddressBrand.Siemens)
        {
            if (dir == "AI" && parsed.Area == "IW")
            {
                var candidate = parsed.ByteOrIndex >= 64
                    ? (parsed.ByteOrIndex - 64) / 2
                    : parsed.ByteOrIndex / 2;
                if (candidate >= 0 && candidate < SidecarProtocolConstants.AnalogChannelCount)
                {
                    slot = candidate;
                    return true;
                }
                return false;
            }

            if (dir == "AO" && parsed.Area == "QW")
            {
                var candidate = parsed.ByteOrIndex >= 80
                    ? (parsed.ByteOrIndex - 80) / 2
                    : parsed.ByteOrIndex / 2;
                if (candidate >= 0 && candidate < SidecarProtocolConstants.AnalogChannelCount)
                {
                    slot = candidate;
                    return true;
                }
                return false;
            }

            if (parsed.Area is "MW" or "DBW")
            {
                var candidate = parsed.ByteOrIndex / 2;
                if (candidate >= 0 && candidate < SidecarProtocolConstants.AnalogChannelCount)
                {
                    slot = candidate;
                    return true;
                }
            }

            return false;
        }

        // Mitsubishi D registers
        if (parsed.Area == "D")
        {
            if (dir == "AI" && parsed.ByteOrIndex >= 100 && parsed.ByteOrIndex < 164)
            {
                slot = parsed.ByteOrIndex - 100;
                return true;
            }

            if (dir == "AO" && parsed.ByteOrIndex >= 200 && parsed.ByteOrIndex < 264)
            {
                slot = parsed.ByteOrIndex - 200;
                return true;
            }

            if (parsed.ByteOrIndex >= 0 && parsed.ByteOrIndex < SidecarProtocolConstants.AnalogChannelCount)
            {
                slot = parsed.ByteOrIndex;
                return true;
            }
        }

        return false;
    }

    /// <summary>
    /// Resolves the effective Int16 analog payload slot for a mapping rule, preferring an
    /// explicit `FrameSlot` when valid and otherwise computing it deterministically from the
    /// bound PLC address (never blindly falling back to `UpiChannel` for offset addresses like IW96).
    /// </summary>
    public static bool TryResolveRuleAnalogSlot(
        SidecarIoMappingRule rule,
        ParsedPlcAddress parsed,
        out int slot)
    {
        if (rule.FrameSlot.HasValue &&
            rule.FrameSlot.Value >= 0 &&
            rule.FrameSlot.Value < SidecarProtocolConstants.AnalogChannelCount)
        {
            slot = rule.FrameSlot.Value;
            return true;
        }

        if (TryResolveAnalogSlot(parsed, rule.Kind, out slot))
        {
            return true;
        }

        if (rule.UpiChannel >= 0 && rule.UpiChannel < SidecarProtocolConstants.AnalogChannelCount)
        {
            slot = rule.UpiChannel;
            return true;
        }

        slot = -1;
        return false;
    }

    /// <summary>
    /// Exact C# mirror of `packages/core/src/io/address-parser.ts:resolvePlcAddressBitSlot`.
    /// Segregates process-image I/Q/X/Y bits (0..127) from M internal memory bits (128..255)
    /// so distinct PLC memory areas never alias inside the 32B UPI bit payload.
    /// </summary>
    public static bool TryResolveBitSlot(ParsedPlcAddress parsed, out int slot)
    {
        slot = -1;
        if (!parsed.IsBit || parsed.FlatBitSlot < 0) return false;
        if (parsed.Area == "M")
        {
            if (parsed.FlatBitSlot >= 128) return false;
            slot = 128 + parsed.FlatBitSlot;
            return true;
        }
        if (parsed.FlatBitSlot >= 128) return false;
        slot = parsed.FlatBitSlot;
        return true;
    }

    public static bool TryResolveRuleBitSlot(
        SidecarIoMappingRule rule,
        ParsedPlcAddress parsed,
        out int slot)
    {
        const int maxBitSlots = SidecarProtocolConstants.BitPayloadBytes * 8;
        if (rule.FrameSlot.HasValue &&
            rule.FrameSlot.Value >= 0 &&
            rule.FrameSlot.Value < maxBitSlots)
        {
            slot = rule.FrameSlot.Value;
            return true;
        }
        return TryResolveBitSlot(parsed, out slot);
    }

    /// <summary>
    /// Maps a single parsed Mitsubishi/Modbus PLC address to its exact non-overlapping Modbus TCP
    /// target address without ever touching unassigned coils or registers.
    ///  - Y (DO): Coils 0..511 (read-only)
    ///  - X (DI): Coils 1024..1535 (write-only)
    ///  - M (DI/DO): Coils 8192+ (Mitsubishi FX5U standard Modbus coil offset)
    ///  - D (AI/AO/HMI): Holding Registers 0+ (Mitsubishi FX5U standard D0 -> 40001 offset 0)
    /// </summary>
    public static bool TryResolveModbusAddress(
        ParsedPlcAddress parsed,
        out bool isCoil,
        out int modbusOffset)
    {
        isCoil = parsed.IsBit;
        modbusOffset = -1;

        if (parsed.Brand == PlcAddressBrand.Mitsubishi)
        {
            switch (parsed.Area)
            {
                case "Y":
                    isCoil = true;
                    modbusOffset = parsed.ByteOrIndex;
                    return modbusOffset >= 0;
                case "X":
                    isCoil = true;
                    modbusOffset = 1024 + parsed.ByteOrIndex;
                    return modbusOffset >= 1024;
                case "M":
                    isCoil = true;
                    modbusOffset = 8192 + parsed.ByteOrIndex;
                    return modbusOffset >= 8192;
                case "D":
                    isCoil = false;
                    modbusOffset = parsed.ByteOrIndex;
                    return modbusOffset >= 0;
            }
        }

        return false;
    }

    public static bool GetBit(byte[] bytes, int bitSlot)
    {
        if (bitSlot < 0 || bitSlot >= bytes.Length * 8) return false;
        return (bytes[bitSlot >> 3] & (1 << (bitSlot & 7))) != 0;
    }

    public static void SetBit(byte[] bytes, int bitSlot, bool value)
    {
        if (bitSlot < 0 || bitSlot >= bytes.Length * 8) return;
        var byteIdx = bitSlot >> 3;
        var mask = (byte)(1 << (bitSlot & 7));
        if (value)
        {
            bytes[byteIdx] |= mask;
        }
        else
        {
            bytes[byteIdx] &= (byte)~mask;
        }
    }
}
