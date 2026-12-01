using System.Collections.Concurrent;
using System.Net;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using PlcSidecar.Protocol;

// P0 32-bit (x86) STA Sidecar host skeleton dedicated to isolating 32-bit MX Component v4 COM calls.
// Zero proprietary Mitsubishi DLLs are bundled; host COM activation occurs dynamically in P3 only when present.

var tokenHex = Console.In.ReadLine()?.Trim();
if (!SessionTokenAuth.IsValidHexFormat(tokenHex))
{
    Console.Error.WriteLine("invalid_session_token_on_stdin");
    return 1;
}

using var staDispatcher = new StaSingleThreadDispatcher();
var driver = new LoopbackMockPlcAdapter();
driver.ConfigureSession(sessionEpoch: 1, cpuRunning: true);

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

    while (ws.State == WebSocketState.Open && !context.RequestAborted.IsCancellationRequested)
    {
        var message = await SidecarWebSocketFraming.ReceiveFullMessageAsync(
            ws,
            SidecarWebSocketFraming.DefaultMaxPayloadBytes,
            context.RequestAborted);

        if (message.MessageType == WebSocketMessageType.Close)
        {
            await ws.CloseAsync(WebSocketCloseStatus.NormalClosure, "closed", CancellationToken.None);
            break;
        }

        if (message.MessageType == WebSocketMessageType.Text)
        {
            var cfg = JsonSerializer.Deserialize<SidecarHandshakeConfig>(message.Payload, SidecarJson.Options);
            if (cfg is not null)
            {
                var evt = await staDispatcher.InvokeAsync(() => driver.ApplyHandshake(cfg));
                var evtBytes = Encoding.UTF8.GetBytes(JsonSerializer.Serialize(evt, SidecarJson.Options));
                await ws.SendAsync(evtBytes, WebSocketMessageType.Text, true, context.RequestAborted);
            }
            continue;
        }

        if (message.MessageType == WebSocketMessageType.Binary)
        {
            var payload = message.Payload;
            var reply = await staDispatcher.InvokeAsync(() => driver.HandleBinaryFrame(payload));
            if (reply is not null)
            {
                await ws.SendAsync(reply, WebSocketMessageType.Binary, true, context.RequestAborted);
            }
        }
    }
});

await app.StartAsync();

var addresses = app.Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>()?.Addresses;
var boundUri = new Uri(addresses!.First());
Console.Out.WriteLine(JsonSerializer.Serialize(new { port = boundUri.Port, arch = "mx86" }));
Console.Out.Flush();

_ = Task.Run(() =>
{
    while (Console.In.ReadLine() is not null) { }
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
