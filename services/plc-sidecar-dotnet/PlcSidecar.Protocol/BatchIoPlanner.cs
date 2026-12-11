namespace PlcSidecar.Protocol;

/// <summary>
/// Represents a coalesced contiguous byte span for batch PLC reads (e.g. Siemens S7 ReadBytes).
/// </summary>
public sealed record ByteReadSpan(
    string Area,
    int DbNumber,
    int StartByte,
    int ByteCount
);

/// <summary>
/// Represents a coalesced contiguous Modbus block read (coils, discrete inputs, or 16-bit registers).
/// </summary>
public sealed record ModbusBlockReadSpan(
    ModbusRegisterKind Kind,
    int StartAddress,
    int Count
);

/// <summary>
/// Pure batching and write-on-change planner shared by live PLC drivers and protocol unit tests.
/// Coalesces sparse per-point I/O rules into compact contiguous block reads so 29-point scenes
/// (e.g., A-19 three-floor elevator) execute in 1-3 network packets instead of 29 serial calls.
/// </summary>
public static class BatchIoPlanner
{
    public const int DefaultMaxGapBytes = 4;
    public const int DefaultMaxSpanBytes = 64;
    public const int DefaultMaxS7WriteItemsPerPdu = 8;
    public const int DefaultMaxModbusCoilsPerSpan = 64;
    public const int DefaultMaxModbusRegistersPerSpan = 32;

    /// <summary>
    /// Splits write descriptors into bounded chunks (default 8 items per S7 PDU) so batched
    /// multi-variable writes stay well below S7-1200's 240B PDU ceiling and NetToPLCSim's 20-item limit.
    /// </summary>
    public static IReadOnlyList<IReadOnlyList<T>> ChunkItems<T>(
        IReadOnlyList<T> items,
        int maxItemsPerChunk = DefaultMaxS7WriteItemsPerPdu)
    {
        if (items.Count == 0) return [];
        var chunkSize = Math.Max(1, maxItemsPerChunk);
        var chunks = new List<IReadOnlyList<T>>((items.Count + chunkSize - 1) / chunkSize);
        for (var i = 0; i < items.Count; i += chunkSize)
        {
            var count = Math.Min(chunkSize, items.Count - i);
            var slice = new T[count];
            for (var j = 0; j < count; j++)
            {
                slice[j] = items[i + j];
            }
            chunks.Add(slice);
        }
        return chunks;
    }

    /// <summary>
    /// Determines whether an S7 multi-write exception indicates a pre-execution PDU/protocol
    /// rejection (zero items applied to the PLC) where sequential single-item fallback is safe.
    /// NEVER returns true for `AggregateException` (partial item-level results where some items
    /// already succeeded in the PLC) or transport `IOException`/`SocketException` failures.
    /// </summary>
    public static bool IsPreExecutionS7MultiWriteRejection(Exception ex)
    {
        if (ex is AggregateException or IOException or System.Net.Sockets.SocketException)
        {
            return false;
        }
        var msg = ex.Message ?? string.Empty;
        return msg.Contains("maximum PDU", StringComparison.OrdinalIgnoreCase)
            || msg.Contains("PDU size", StringComparison.OrdinalIgnoreCase)
            || msg.Contains("MaxPDUSize", StringComparison.OrdinalIgnoreCase)
            || msg.Contains("WriteMultiple", StringComparison.OrdinalIgnoreCase)
            || msg.Contains("not supported", StringComparison.OrdinalIgnoreCase);
    }

    /// <summary>
    /// Flattens `AggregateException` item errors from `S7WriteMultiple.ParseResponse` into a
    /// concise single-line diagnostic string without hiding which address failed.
    /// </summary>
    public static string FormatS7WriteException(Exception ex)
    {
        if (ex is AggregateException agg)
        {
            var flat = agg.Flatten().InnerExceptions;
            if (flat.Count == 1)
            {
                return SidecarDetailFormatter.FormatException(flat[0]);
            }
            var parts = flat.Take(3).Select(SidecarDetailFormatter.FormatException);
            var suffix = flat.Count > 3 ? $" (+{flat.Count - 3} more)" : string.Empty;
            return SidecarDetailFormatter.Sanitize(string.Join("; ", parts) + suffix, maxLen: 220);
        }
        return SidecarDetailFormatter.FormatException(ex);
    }

    /// <summary>
    /// Coalesces byte ranges `(Area, DbNumber, ByteOffset, WidthBytes)` into contiguous spans.
    /// Never merges across distinct areas or DB numbers, and respects `maxGapBytes` and `maxSpanBytes`.
    /// </summary>
    public static IReadOnlyList<ByteReadSpan> CoalesceByteSpans(
        IEnumerable<(string Area, int DbNumber, int ByteOffset, int WidthBytes)> items,
        int maxGapBytes = DefaultMaxGapBytes,
        int maxSpanBytes = DefaultMaxSpanBytes)
    {
        var result = new List<ByteReadSpan>();
        var grouped = items
            .Where(i => i.ByteOffset >= 0 && i.WidthBytes > 0)
            .GroupBy(i => (i.Area, i.DbNumber))
            .OrderBy(g => g.Key.Area, StringComparer.Ordinal)
            .ThenBy(g => g.Key.DbNumber);

        foreach (var group in grouped)
        {
            var sorted = group
                .OrderBy(i => i.ByteOffset)
                .ThenBy(i => i.WidthBytes)
                .ToList();
            if (sorted.Count == 0) continue;

            var spanStart = sorted[0].ByteOffset;
            var spanEnd = sorted[0].ByteOffset + sorted[0].WidthBytes;

            for (var i = 1; i < sorted.Count; i++)
            {
                var next = sorted[i];
                var nextEnd = next.ByteOffset + next.WidthBytes;
                var gap = next.ByteOffset - spanEnd;
                var candidateEnd = Math.Max(spanEnd, nextEnd);
                var candidateCount = candidateEnd - spanStart;

                if (gap <= maxGapBytes && candidateCount <= maxSpanBytes)
                {
                    spanEnd = candidateEnd;
                }
                else
                {
                    result.Add(new ByteReadSpan(group.Key.Area, group.Key.DbNumber, spanStart, spanEnd - spanStart));
                    spanStart = next.ByteOffset;
                    spanEnd = nextEnd;
                }
            }

            result.Add(new ByteReadSpan(group.Key.Area, group.Key.DbNumber, spanStart, spanEnd - spanStart));
        }

        return result;
    }

    /// <summary>
    /// Coalesces Modbus read targets into contiguous `(Kind, StartAddress, Count)` block requests.
    /// Defaults to `maxGap = 0` (strictly contiguous) so unmapped reserved registers sitting between
    /// two valid sparse addresses are never bridged into a failing block read.
    /// </summary>
    public static IReadOnlyList<ModbusBlockReadSpan> CoalesceModbusReadSpans(
        IEnumerable<(ModbusRegisterKind Kind, int WireAddress)> items,
        int maxGap = 0)
    {
        var result = new List<ModbusBlockReadSpan>();
        var grouped = items
            .Where(i => i.WireAddress >= 0 && i.WireAddress <= 65535)
            .GroupBy(i => i.Kind)
            .OrderBy(g => (int)g.Key);

        foreach (var group in grouped)
        {
            var maxCount = group.Key is ModbusRegisterKind.Coil or ModbusRegisterKind.DiscreteInput
                ? DefaultMaxModbusCoilsPerSpan
                : DefaultMaxModbusRegistersPerSpan;

            var sorted = group
                .Select(i => i.WireAddress)
                .Distinct()
                .OrderBy(a => a)
                .ToList();
            if (sorted.Count == 0) continue;

            var spanStart = sorted[0];
            var spanEnd = sorted[0] + 1;

            for (var i = 1; i < sorted.Count; i++)
            {
                var addr = sorted[i];
                var gap = addr - spanEnd;
                var candidateCount = (addr + 1) - spanStart;
                if (gap <= maxGap && candidateCount <= maxCount)
                {
                    spanEnd = addr + 1;
                }
                else
                {
                    result.Add(new ModbusBlockReadSpan(group.Key, spanStart, spanEnd - spanStart));
                    spanStart = addr;
                    spanEnd = addr + 1;
                }
            }

            result.Add(new ModbusBlockReadSpan(group.Key, spanStart, spanEnd - spanStart));
        }

        return result;
    }
}

/// <summary>
/// Tracks last-written DI bits and AI words so live drivers only emit PLC writes when values
/// actually change, with a periodic full refresh (default every 25 cycles = 500ms at 20ms)
/// to recover cleanly if the PLC clears inputs on restart.
/// </summary>
public sealed class WriteOnChangeCache
{
    private readonly Dictionary<string, bool> _lastBits = new(StringComparer.Ordinal);
    private readonly Dictionary<string, short> _lastWords = new(StringComparer.Ordinal);
    private int _cyclesSinceRefresh;

    public int FullRefreshIntervalCycles { get; }

    public WriteOnChangeCache(int fullRefreshIntervalCycles = 25)
    {
        FullRefreshIntervalCycles = Math.Max(1, fullRefreshIntervalCycles);
    }

    public void Clear()
    {
        _lastBits.Clear();
        _lastWords.Clear();
        _cyclesSinceRefresh = 0;
    }

    public bool BeginCycleForceRefresh(bool allowForceRefresh = true)
    {
        if (_cyclesSinceRefresh == 0)
        {
            _cyclesSinceRefresh = 1;
            return true;
        }
        if (_cyclesSinceRefresh + 1 >= FullRefreshIntervalCycles)
        {
            if (!allowForceRefresh)
            {
                // Defer periodic full refresh by one cycle so it never stacks onto a CPU-status poll cycle.
                _cyclesSinceRefresh = FullRefreshIntervalCycles - 1;
                return false;
            }
            // Reset to 1 (not 0) so the immediately following cycle does not trigger a duplicate refresh.
            _cyclesSinceRefresh = 1;
            return true;
        }
        _cyclesSinceRefresh += 1;
        return false;
    }

    public bool ShouldWriteBit(string key, bool value, bool forceRefresh)
    {
        if (forceRefresh || !_lastBits.TryGetValue(key, out var prev) || prev != value)
        {
            _lastBits[key] = value;
            return true;
        }
        return false;
    }

    public bool ShouldWriteWord(string key, short value, bool forceRefresh)
    {
        if (forceRefresh || !_lastWords.TryGetValue(key, out var prev) || prev != value)
        {
            _lastWords[key] = value;
            return true;
        }
        return false;
    }
}
