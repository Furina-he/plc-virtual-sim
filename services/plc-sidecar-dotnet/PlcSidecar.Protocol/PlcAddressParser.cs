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
