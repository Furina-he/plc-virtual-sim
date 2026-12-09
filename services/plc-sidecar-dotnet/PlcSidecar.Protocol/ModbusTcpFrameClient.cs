using System.Buffers.Binary;
using System.Net.Sockets;

namespace PlcSidecar.Protocol;

/// <summary>
/// Clean, zero-dependency, Modbus.org-compliant Modbus TCP (MBAP) client supporting:
/// - Bounded TCP connect timeout (never hangs 21s on unreachable IPs)
/// - Batch reads: FC01 ReadCoils, FC02 ReadDiscreteInputs, FC03 ReadHoldingRegisters, FC04 ReadInputRegisters
/// - Writes: FC05 WriteSingleCoil, FC06 WriteSingleRegister
/// - Explicit Unit ID (1..247), transaction ID validation, and clear Modbus exception reporting
/// </summary>
public sealed class ModbusTcpFrameClient : IModbusIoTransport, IDisposable
{
    private readonly string _host;
    private readonly int _port;
    private readonly byte _unitId;
    private readonly int _ioTimeoutMs;

    private TcpClient? _tcp;
    private NetworkStream? _stream;
    private ushort _txId;

    public bool IsConnected => _tcp?.Connected == true && _stream is not null;

    public ModbusTcpFrameClient(string host, int port = 502, byte unitId = 1, int ioTimeoutMs = 1500)
    {
        _host = string.IsNullOrWhiteSpace(host) ? "127.0.0.1" : host.Trim();
        _port = port;
        _unitId = Math.Clamp(unitId, (byte)1, (byte)247);
        _ioTimeoutMs = Math.Max(200, ioTimeoutMs);
    }

    public void Connect(int connectTimeoutMs = 3500, CancellationToken cancellationToken = default)
    {
        Close();
        var tcp = new TcpClient { NoDelay = true };
        using var cts = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        cts.CancelAfter(Math.Max(200, connectTimeoutMs));

        try
        {
            tcp.ConnectAsync(_host, _port, cts.Token).AsTask().GetAwaiter().GetResult();
            var stream = tcp.GetStream();
            stream.ReadTimeout = _ioTimeoutMs;
            stream.WriteTimeout = _ioTimeoutMs;
            _tcp = tcp;
            _stream = stream;
        }
        catch
        {
            tcp.Dispose();
            throw;
        }
    }

    public void Close()
    {
        try { _stream?.Dispose(); } catch { /* ignore */ }
        try { _tcp?.Dispose(); } catch { /* ignore */ }
        _stream = null;
        _tcp = null;
    }

    public void Dispose() => Close();

    public bool[] ReadCoils(int startAddress, int count) => ReadBitsCore(0x01, startAddress, count);

    public bool[] ReadDiscreteInputs(int startAddress, int count) => ReadBitsCore(0x02, startAddress, count);

    public short[] ReadHoldingRegisters(int startAddress, int count) => ReadWordsCore(0x03, startAddress, count);

    public short[] ReadInputRegisters(int startAddress, int count) => ReadWordsCore(0x04, startAddress, count);

    public void WriteSingleCoil(int address, bool value)
    {
        ValidateAddress(address);
        Span<byte> pdu = stackalloc byte[5];
        pdu[0] = 0x05;
        BinaryPrimitives.WriteUInt16BigEndian(pdu.Slice(1, 2), (ushort)address);
        BinaryPrimitives.WriteUInt16BigEndian(pdu.Slice(3, 2), value ? (ushort)0xFF00 : (ushort)0x0000);
        var resp = Transact(pdu);
        if (resp.Length < 5 || resp[0] != 0x05)
        {
            throw new IOException($"modbus_unexpected_fc05_response(len={resp.Length})");
        }
    }

    public void WriteSingleRegister(int address, short value)
    {
        ValidateAddress(address);
        Span<byte> pdu = stackalloc byte[5];
        pdu[0] = 0x06;
        BinaryPrimitives.WriteUInt16BigEndian(pdu.Slice(1, 2), (ushort)address);
        BinaryPrimitives.WriteInt16BigEndian(pdu.Slice(3, 2), value);
        var resp = Transact(pdu);
        if (resp.Length < 5 || resp[0] != 0x06)
        {
            throw new IOException($"modbus_unexpected_fc06_response(len={resp.Length})");
        }
    }

    // IModbusIoTransport implementation
    public void WriteCoil(int address, bool value) => WriteSingleCoil(address, value);

    public bool TryReadCoil(int address, out bool value)
    {
        try
        {
            value = ReadCoils(address, 1)[0];
            return true;
        }
        catch
        {
            value = false;
            return false;
        }
    }

    public void WriteHoldingRegister(int address, short value) => WriteSingleRegister(address, value);

    public bool TryReadHoldingRegister(int address, out short value)
    {
        try
        {
            value = ReadHoldingRegisters(address, 1)[0];
            return true;
        }
        catch
        {
            value = 0;
            return false;
        }
    }

    public bool TryReadDiscreteInput(int address, out bool value)
    {
        try
        {
            value = ReadDiscreteInputs(address, 1)[0];
            return true;
        }
        catch
        {
            value = false;
            return false;
        }
    }

    public bool TryReadInputRegister(int address, out short value)
    {
        try
        {
            value = ReadInputRegisters(address, 1)[0];
            return true;
        }
        catch
        {
            value = 0;
            return false;
        }
    }

    public bool[] ReadCoilsBlock(int startAddress, int count) => ReadCoils(startAddress, count);
    public bool[] ReadDiscreteInputsBlock(int startAddress, int count) => ReadDiscreteInputs(startAddress, count);
    public short[] ReadHoldingRegistersBlock(int startAddress, int count) => ReadHoldingRegisters(startAddress, count);
    public short[] ReadInputRegistersBlock(int startAddress, int count) => ReadInputRegisters(startAddress, count);

    private bool[] ReadBitsCore(byte functionCode, int startAddress, int count)
    {
        ValidateAddress(startAddress);
        if (count < 1 || count > 2000)
        {
            throw new ArgumentOutOfRangeException(nameof(count), "Modbus bit count must be in [1, 2000]");
        }
        Span<byte> pdu = stackalloc byte[5];
        pdu[0] = functionCode;
        BinaryPrimitives.WriteUInt16BigEndian(pdu.Slice(1, 2), (ushort)startAddress);
        BinaryPrimitives.WriteUInt16BigEndian(pdu.Slice(3, 2), (ushort)count);
        var resp = Transact(pdu);
        var expectedBytes = (count + 7) / 8;
        if (resp.Length < 2 + expectedBytes || resp[0] != functionCode)
        {
            throw new IOException($"modbus_truncated_bit_response(fc=0x{functionCode:X2},len={resp.Length})");
        }
        var bits = new bool[count];
        for (var i = 0; i < count; i++)
        {
            bits[i] = (resp[2 + (i >> 3)] & (1 << (i & 7))) != 0;
        }
        return bits;
    }

    private short[] ReadWordsCore(byte functionCode, int startAddress, int count)
    {
        ValidateAddress(startAddress);
        if (count < 1 || count > 125)
        {
            throw new ArgumentOutOfRangeException(nameof(count), "Modbus register count must be in [1, 125]");
        }
        Span<byte> pdu = stackalloc byte[5];
        pdu[0] = functionCode;
        BinaryPrimitives.WriteUInt16BigEndian(pdu.Slice(1, 2), (ushort)startAddress);
        BinaryPrimitives.WriteUInt16BigEndian(pdu.Slice(3, 2), (ushort)count);
        var resp = Transact(pdu);
        var expectedBytes = count * 2;
        if (resp.Length < 2 + expectedBytes || resp[0] != functionCode)
        {
            throw new IOException($"modbus_truncated_word_response(fc=0x{functionCode:X2},len={resp.Length})");
        }
        var words = new short[count];
        for (var i = 0; i < count; i++)
        {
            words[i] = BinaryPrimitives.ReadInt16BigEndian(resp.AsSpan(2 + i * 2, 2));
        }
        return words;
    }

    private byte[] Transact(ReadOnlySpan<byte> pdu)
    {
        var stream = _stream ?? throw new IOException("modbus_tcp_not_connected");
        var txId = ++_txId;
        var frame = new byte[7 + pdu.Length];
        BinaryPrimitives.WriteUInt16BigEndian(frame.AsSpan(0, 2), txId);
        BinaryPrimitives.WriteUInt16BigEndian(frame.AsSpan(2, 2), 0); // Modbus protocol ID = 0
        BinaryPrimitives.WriteUInt16BigEndian(frame.AsSpan(4, 2), checked((ushort)(1 + pdu.Length)));
        frame[6] = _unitId;
        pdu.CopyTo(frame.AsSpan(7));

        stream.Write(frame, 0, frame.Length);

        var mbap = new byte[7];
        ReadExact(stream, mbap);
        var respTxId = BinaryPrimitives.ReadUInt16BigEndian(mbap.AsSpan(0, 2));
        var protoId = BinaryPrimitives.ReadUInt16BigEndian(mbap.AsSpan(2, 2));
        var length = BinaryPrimitives.ReadUInt16BigEndian(mbap.AsSpan(4, 2));
        if (protoId != 0 || length < 2 || length > 260)
        {
            throw new IOException($"modbus_invalid_mbap_header(proto={protoId},len={length})");
        }

        var respPdu = new byte[length - 1];
        ReadExact(stream, respPdu);
        if (respTxId != txId)
        {
            throw new IOException($"modbus_tx_id_mismatch(expected={txId},got={respTxId})");
        }

        if ((respPdu[0] & 0x80) != 0)
        {
            var excCode = respPdu.Length >= 2 ? respPdu[1] : (byte)0;
            throw new IOException($"modbus_exception(fc=0x{respPdu[0] & 0x7F:X2},code=0x{excCode:X2}:{DescribeExceptionCode(excCode)})");
        }

        return respPdu;
    }

    private static void ReadExact(NetworkStream stream, byte[] buffer)
    {
        var offset = 0;
        while (offset < buffer.Length)
        {
            var n = stream.Read(buffer, offset, buffer.Length - offset);
            if (n <= 0)
            {
                throw new IOException("modbus_tcp_peer_closed");
            }
            offset += n;
        }
    }

    private static void ValidateAddress(int address)
    {
        if (address < 0 || address > 65535)
        {
            throw new ArgumentOutOfRangeException(nameof(address), $"Modbus address {address} out of [0, 65535]");
        }
    }

    private static string DescribeExceptionCode(byte code) => code switch
    {
        0x01 => "IllegalFunction",
        0x02 => "IllegalDataAddress",
        0x03 => "IllegalDataValue",
        0x04 => "SlaveDeviceFailure",
        0x05 => "Acknowledge",
        0x06 => "SlaveDeviceBusy",
        0x0A => "GatewayPathUnavailable",
        0x0B => "GatewayTargetFailedToRespond",
        _ => "UnknownException",
    };
}
