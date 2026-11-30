using System.Net;
using System.Net.WebSockets;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using PlcSidecar.Protocol;

// P0 x64 Sidecar host skeleton:
// - Binds strictly to 127.0.0.1:0 (dynamic ephemeral port)
// - Reads 32-byte hex sessionToken from stdin; rejects mismatched WebSocket clients with HTTP 403
// - Exits cleanly when parent Electron process closes stdin
// - Links MIT S7netplus & IoTClient packages (live adapters wired in P3; P0 defaults to LoopbackMockPlcAdapter)

var tokenHex = Console.In.ReadLine()?.Trim();
if (!SessionTokenAuth.IsValidHexFormat(tokenHex))
{
    Console.Error.WriteLine("invalid_session_token_on_stdin");
    return 1;
}

// Verify MIT protocol library assemblies are linked cleanly at compile time (used in P3 live drivers)
_ = typeof(S7.Net.Plc);
_ = typeof(IoTClient.Clients.PLC.MitsubishiClient);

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
    var recvBuffer = new byte[4096];

    while (ws.State == WebSocketState.Open && !context.RequestAborted.IsCancellationRequested)
    {
        var result = await ws.ReceiveAsync(recvBuffer, context.RequestAborted);
        if (result.MessageType == WebSocketMessageType.Close)
        {
            await ws.CloseAsync(WebSocketCloseStatus.NormalClosure, "closed", CancellationToken.None);
            break;
        }

        if (result.MessageType == WebSocketMessageType.Binary)
        {
            var reply = driver.HandleBinaryFrame(recvBuffer.AsSpan(0, result.Count));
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
Console.Out.WriteLine(JsonSerializer.Serialize(new { port = boundUri.Port, arch = "x64" }));
Console.Out.Flush();

_ = Task.Run(() =>
{
    while (Console.In.ReadLine() is not null) { }
    app.Lifetime.StopApplication();
});

await app.WaitForShutdownAsync();
return 0;
