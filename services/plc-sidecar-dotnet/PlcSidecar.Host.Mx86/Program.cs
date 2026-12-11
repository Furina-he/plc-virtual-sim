using System.Buffers.Binary;
using System.Collections.Concurrent;
using System.Net;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using System.Threading.Channels;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using PlcSidecar.Host.Mx86;
using PlcSidecar.Protocol;

// P3/P5 32-bit (x86) STA Sidecar host dedicated to isolating 32-bit MX Component v4 COM calls.
// Supports read-only `--probe-env` JSON diagnostic mode (no COM activation).
// Zero proprietary Mitsubishi DLLs are bundled; host COM activation occurs dynamically on the STA worker.

var mockMode = HardwareIsolationGuard.IsTestOrMockEnvironment(args);
if (args.Any(a => string.Equals(a, "--probe-env", StringComparison.OrdinalIgnoreCase)))
{
    var report = SidecarEnvProbe.Collect("mx86", mockMode);
    Console.Out.WriteLine(JsonSerializer.Serialize(report, SidecarJson.Options));
    Console.Out.Flush();
    return 0;
}

var tokenHex = Console.In.ReadLine()?.Trim();
if (!SessionTokenAuth.IsValidHexFormat(tokenHex))
{
    Console.Error.WriteLine("invalid_session_token_on_stdin");
    return 1;
}

using var staDispatcher = new StaSingleThreadDispatcher();
using var driver = new MxComponentV4StaDriver(mockMode);
await staDispatcher.InvokeAsync(() =>
{
    driver.ConfigureSession(sessionEpoch: 1, cpuRunning: false);
    return true;
});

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
                            await staDispatcher.InvokeAsync(() => { driver.FreezeOnDisconnect(); return true; });
                            continue;
                        }
                        if (string.Equals(msgType, "mock_control", StringComparison.OrdinalIgnoreCase))
                        {
                            var ctrl = JsonSerializer.Deserialize<SidecarMockControlCommand>(message.Payload, SidecarJson.Options);
                            if (ctrl is not null)
                            {
                                evt = await staDispatcher.InvokeAsync(() => driver.ApplyMockControl(ctrl));
                            }
                        }
                    }
                    else
                    {
                        var cfg = JsonSerializer.Deserialize<SidecarHandshakeConfig>(message.Payload, SidecarJson.Options);
                        if (cfg is not null)
                        {
                            evt = await staDispatcher.InvokeAsync(() => driver.ApplyHandshake(cfg));
                        }
                    }

                    if (evt is not null && ws.State == WebSocketState.Open && !wsCts.IsCancellationRequested)
                    {
                        var evtBytes = Encoding.UTF8.GetBytes(JsonSerializer.Serialize(evt, SidecarJson.Options));
                        await ws.SendAsync(evtBytes, WebSocketMessageType.Text, true, wsCts.Token);
                    }
                    continue;
                }

                if (message.MessageType == WebSocketMessageType.Binary && message.Payload.Length >= 5)
                {
                    var payload = message.Payload;
                    var frameEpoch = BinaryPrimitives.ReadUInt32LittleEndian(payload.AsSpan(1, 4));
                    if (driver.IsEpochAborted(frameEpoch) || ws.State != WebSocketState.Open || wsCts.IsCancellationRequested)
                    {
                        continue;
                    }

                    var (reply, stateEvents) = await staDispatcher.InvokeAsync(() =>
                    {
                        if (driver.IsEpochAborted(frameEpoch) || driver.State == PlcConnectionState.DisconnectedFrozen)
                        {
                            return ((byte[]?)null, new List<SidecarConnectionEvent>());
                        }
                        var r = driver.HandleBinaryFrame(payload);
                        var evts = new List<SidecarConnectionEvent>();
                        while (driver.DequeuePendingStateEvent() is { } e) evts.Add(e);
                        return (r, evts);
                    });
                    if (driver.IsEpochAborted(frameEpoch) || ws.State != WebSocketState.Open || wsCts.IsCancellationRequested)
                    {
                        continue;
                    }
                    foreach (var stateEvt in stateEvents)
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
        catch (OperationCanceledException)
        {
            await staDispatcher.InvokeAsync(() => { driver.FreezeOnDisconnect(); return true; });
        }
        catch (WebSocketException)
        {
            await staDispatcher.InvokeAsync(() => { driver.FreezeOnDisconnect(); return true; });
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
                await staDispatcher.InvokeAsync(() => { driver.FreezeOnDisconnect(); return true; });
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
                    // ignore malformed JSON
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
        await staDispatcher.InvokeAsync(() => { driver.FreezeOnDisconnect(); return true; });
    }
});

await app.StartAsync();

var addresses = app.Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>()?.Addresses;
var boundUri = new Uri(addresses!.First());
Console.Out.WriteLine(JsonSerializer.Serialize(new { port = boundUri.Port, arch = "mx86", mockMode }));
Console.Out.Flush();

_ = Task.Run(() =>
{
    while (Console.In.ReadLine() is not null) { }
    _ = staDispatcher.InvokeAsync(() => { driver.FreezeOnDisconnect(); return true; });
    app.Lifetime.StopApplication();
});

await app.WaitForShutdownAsync();
return 0;

/// <summary>
/// Serializes all COM work onto a single dedicated STA thread, preventing
/// AccessViolationException when invoking 32-bit MX Component v4 ActUtlType.
/// </summary>
file sealed class StaSingleThreadDispatcher : IDisposable
{
    private readonly BlockingCollection<Action> _queue = new();
    private readonly Thread _thread;

    public StaSingleThreadDispatcher()
    {
        _thread = new Thread(() =>
        {
            foreach (var work in _queue.GetConsumingEnumerable())
            {
                work();
            }
        })
        {
            IsBackground = true,
            Name = "Mx86-STA-Worker",
        };
        if (OperatingSystem.IsWindows())
        {
            _thread.SetApartmentState(ApartmentState.STA);
        }
        _thread.Start();
    }

    public Task<T> InvokeAsync<T>(Func<T> func)
    {
        var tcs = new TaskCompletionSource<T>(TaskCreationOptions.RunContinuationsAsynchronously);
        _queue.Add(() =>
        {
            try
            {
                tcs.SetResult(func());
            }
            catch (Exception ex)
            {
                tcs.SetException(ex);
            }
        });
        return tcs.Task;
    }

    public void Dispose()
    {
        _queue.CompleteAdding();
        _thread.Join(TimeSpan.FromSeconds(2));
        _queue.Dispose();
    }
}
