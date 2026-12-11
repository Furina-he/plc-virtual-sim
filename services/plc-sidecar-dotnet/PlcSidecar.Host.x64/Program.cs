using System.Buffers.Binary;
using System.Net;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using System.Threading.Channels;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using PlcSidecar.Host.x64;
using PlcSidecar.Protocol;

// P3/P5/P10 x64 Sidecar host:
// - Supports read-only `--probe-env` JSON diagnostic mode (no live PLC/COM activation)
// - Supports read-only `--probe-plc <host>` auto-detection + Generic Modbus fallback recommendation
// - Binds strictly to 127.0.0.1:0 (dynamic ephemeral port)
// - Reads 32-byte hex sessionToken from stdin; rejects mismatched WebSocket clients with HTTP 403
// - Reassembles fragmented WebSocket messages (EndOfMessage) and handles JSON handshake + mock control
// - Routes S7NetPlus / PLCSIM / IoTClient MC 3E / Generic Modbus TCP / MX Component v5 x64 / LoopbackMockPlcAdapter
// - Exits cleanly when parent Electron process closes stdin

var mockMode = HardwareIsolationGuard.IsTestOrMockEnvironment(args);
if (args.Any(a => string.Equals(a, "--probe-env", StringComparison.OrdinalIgnoreCase)))
{
    var report = SidecarEnvProbe.Collect("x64", mockMode);
    Console.Out.WriteLine(JsonSerializer.Serialize(report, SidecarJson.Options));
    Console.Out.Flush();
    return 0;
}

var probePlcIdx = Array.FindIndex(args, a => string.Equals(a, "--probe-plc", StringComparison.OrdinalIgnoreCase));
if (probePlcIdx >= 0)
{
    if (mockMode || HardwareIsolationGuard.IsTestOrMockEnvironment())
    {
        Console.Error.WriteLine(SidecarDiagnosticCodes.LivePlcHardwareForbiddenInTestMode);
        return 2;
    }
    var targetHost = probePlcIdx + 1 < args.Length ? args[probePlcIdx + 1] : "127.0.0.1";
    using var probeCts = new CancellationTokenSource(TimeSpan.FromSeconds(5));
    var probeReport = await PlcAutoProber.ProbeHostAsync(targetHost, probeCts.Token);
    Console.Out.WriteLine(JsonSerializer.Serialize(probeReport, SidecarJson.Options));
    Console.Out.Flush();
    return 0;
}

var tokenHex = Console.In.ReadLine()?.Trim();
if (!SessionTokenAuth.IsValidHexFormat(tokenHex))
{
    Console.Error.WriteLine("invalid_session_token_on_stdin");
    return 1;
}

using var driver = new X64PlcBridgeRouter(mockMode);
driver.ConfigureSession(sessionEpoch: 1, cpuRunning: false);

var builder = WebApplication.CreateSlimBuilder(args);
builder.Logging.ClearProviders();
builder.WebHost.ConfigureKestrel(options =>
{
    options.Listen(IPAddress.Loopback, 0);
});

var app = builder.Build();
app.UseWebSockets();

app.Map("/ws", async context =>
{
    var provided = context.Request.Headers["X-Session-Token"].FirstOrDefault()
        ?? context.Request.Query["token"].FirstOrDefault();

    if (!SessionTokenAuth.ConstantTimeEquals(tokenHex!, provided))
    {
        context.Response.StatusCode = StatusCodes.Status403Forbidden;
        return;
    }

    if (!context.WebSockets.IsWebSocketRequest)
    {
        context.Response.StatusCode = StatusCodes.Status400BadRequest;
        return;
    }

    using var ws = await context.WebSockets.AcceptWebSocketAsync();
    using var wsCts = CancellationTokenSource.CreateLinkedTokenSource(context.RequestAborted);
    var inbox = Channel.CreateBounded<WebSocketFrameMessage>(new BoundedChannelOptions(16)
    {
        FullMode = BoundedChannelFullMode.Wait,
        SingleReader = true,
        SingleWriter = true,
    });

    // Sequential driver worker: keeps all PLC socket calls single-threaded while the WebSocket
    // receive loop stays unblocked to observe `session_freeze` / Close frames immediately.
    var workerTask = Task.Run(async () =>
    {
        try
        {
            await foreach (var message in inbox.Reader.ReadAllAsync(CancellationToken.None))
            {
                if (message.MessageType == WebSocketMessageType.Text)
                {
                    using var doc = JsonDocument.Parse(message.Payload);
                    SidecarConnectionEvent? evt = null;
                    if (doc.RootElement.TryGetProperty("type", out var typeProp))
                    {
                        var msgType = typeProp.GetString();
                        if (string.Equals(msgType, "session_freeze", StringComparison.OrdinalIgnoreCase))
                        {
                            driver.FreezeOnDisconnect();
                            continue;
                        }
                        if (string.Equals(msgType, "mock_control", StringComparison.OrdinalIgnoreCase))
                        {
                            var ctrl = JsonSerializer.Deserialize<SidecarMockControlCommand>(message.Payload, SidecarJson.Options);
                            if (ctrl is not null)
                            {
                                evt = driver.ApplyMockControl(ctrl);
                            }
                        }
                    }
                    else
                    {
                        var cfg = JsonSerializer.Deserialize<SidecarHandshakeConfig>(message.Payload, SidecarJson.Options);
                        if (cfg is not null)
                        {
                            evt = driver.ApplyHandshake(cfg, wsCts.Token);
                        }
                    }

                    if (evt is not null && ws.State == WebSocketState.Open && !wsCts.IsCancellationRequested)
                    {
                        var evtBytes = Encoding.UTF8.GetBytes(JsonSerializer.Serialize(evt, SidecarJson.Options));
                        await ws.SendAsync(evtBytes, WebSocketMessageType.Text, true, wsCts.Token);
                    }
                    continue;
                }

                if (message.MessageType == WebSocketMessageType.Binary)
                {
                    if (message.Payload.Length >= 5)
                    {
                        var frameEpoch = BinaryPrimitives.ReadUInt32LittleEndian(message.Payload.AsSpan(1, 4));
                        if (driver.IsEpochAborted(frameEpoch) ||
                            driver.State == PlcConnectionState.DisconnectedFrozen ||
                            ws.State != WebSocketState.Open ||
                            wsCts.IsCancellationRequested)
                        {
                            continue;
                        }

                        var reply = driver.HandleBinaryFrame(message.Payload);
                        if (driver.IsEpochAborted(frameEpoch) || ws.State != WebSocketState.Open || wsCts.IsCancellationRequested)
                        {
                            continue;
                        }

                        while (driver.DequeuePendingStateEvent() is { } stateEvt)
                        {
                            var stateBytes = Encoding.UTF8.GetBytes(JsonSerializer.Serialize(stateEvt, SidecarJson.Options));
                            await ws.SendAsync(stateBytes, WebSocketMessageType.Text, true, wsCts.Token);
                        }
                        if (reply is not null)
                        {
                            await ws.SendAsync(reply, WebSocketMessageType.Binary, true, wsCts.Token);
                        }
                    }
                }
            }
        }
        catch (OperationCanceledException)
        {
            driver.FreezeOnDisconnect();
        }
        catch (WebSocketException)
        {
            driver.FreezeOnDisconnect();
        }
    });

    try
    {
        while (ws.State == WebSocketState.Open && !wsCts.IsCancellationRequested)
        {
            var message = await SidecarWebSocketFraming.ReceiveFullMessageAsync(
                ws,
                SidecarWebSocketFraming.DefaultMaxPayloadBytes,
                wsCts.Token);

            if (message.MessageType == WebSocketMessageType.Close)
            {
                driver.RequestAbortEpoch(driver.SessionEpoch);
                wsCts.Cancel();
                inbox.Writer.TryComplete();
                await workerTask;
                driver.FreezeOnDisconnect();
                if (ws.State == WebSocketState.CloseReceived)
                {
                    await ws.CloseAsync(WebSocketCloseStatus.NormalClosure, "closed", CancellationToken.None);
                }
                break;
            }

            if (message.MessageType == WebSocketMessageType.Text)
            {
                var isSessionFreeze = false;
                try
                {
                    using var doc = JsonDocument.Parse(message.Payload);
                    if (doc.RootElement.TryGetProperty("type", out var typeProp) &&
                        string.Equals(typeProp.GetString(), "session_freeze", StringComparison.OrdinalIgnoreCase))
                    {
                        isSessionFreeze = true;
                        var targetEpoch = doc.RootElement.TryGetProperty("sessionEpoch", out var epochProp) &&
                            epochProp.TryGetUInt32(out var parsedEpoch)
                            ? parsedEpoch
                            : driver.SessionEpoch;
                        driver.RequestAbortEpoch(targetEpoch);
                    }
                }
                catch
                {
                    // malformed JSON will be ignored safely
                }
                if (isSessionFreeze)
                {
                    inbox.Writer.TryWrite(message);
                    continue;
                }
            }
            else if (message.MessageType == WebSocketMessageType.Binary && message.Payload.Length >= 5)
            {
                var frameEpoch = BinaryPrimitives.ReadUInt32LittleEndian(message.Payload.AsSpan(1, 4));
                if (driver.IsEpochAborted(frameEpoch))
                {
                    continue;
                }
            }

            await inbox.Writer.WriteAsync(message, wsCts.Token);
        }
    }
    catch (OperationCanceledException)
    {
        driver.RequestAbortEpoch(driver.SessionEpoch);
    }
    catch (WebSocketException)
    {
        driver.RequestAbortEpoch(driver.SessionEpoch);
    }
    finally
    {
        wsCts.Cancel();
        inbox.Writer.TryComplete();
        try { await workerTask; } catch { /* ignore */ }
        driver.FreezeOnDisconnect();
    }
});

await app.StartAsync();

var addresses = app.Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>()?.Addresses;
var boundUri = new Uri(addresses!.First());
Console.Out.WriteLine(JsonSerializer.Serialize(new { port = boundUri.Port, arch = "x64", mockMode }));
Console.Out.Flush();

_ = Task.Run(() =>
{
    while (Console.In.ReadLine() is not null) { }
    driver.FreezeOnDisconnect();
    app.Lifetime.StopApplication();
});

await app.WaitForShutdownAsync();
return 0;
