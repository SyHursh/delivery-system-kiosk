using System.Collections.Concurrent;
using System.Text;
using System.Text.Json;

var builder = WebApplication.CreateBuilder(args);

builder.WebHost.ConfigureKestrel(options =>
{
    options.ListenAnyIP(5000);
});

builder.Services.AddSingleton<OrderStore>();
builder.Services.AddSingleton<SseHub>();

var app = builder.Build();

app.UseDefaultFiles();
app.UseStaticFiles();

var store = app.Services.GetRequiredService<OrderStore>();
var hub = app.Services.GetRequiredService<SseHub>();

await store.LoadAsync();

app.MapGet("/api/orders", () => store.GetAll());

app.MapPost("/api/orders", async (NewOrder dto) =>
{
    var items = new List<OrderItem>();
    foreach (var it in dto.Items)
    {
        var name = it.OrderType.Trim();
        var qty = Math.Max(1, it.Quantity);
        var price = ProductCatalog.GetPrice(name);
        items.Add(new OrderItem(name, qty, price, price * qty));
    }
    if (items.Count == 0) return Results.BadRequest("At least one item is required.");
    var total = items.Sum(i => i.LineTotalBd);
    var order = new Order(
        Guid.NewGuid(),
        dto.Name.Trim(),
        dto.GradeLevel.Trim(),
        dto.Section.Trim(),
        items,
        total,
        "Pending",
        DateTime.UtcNow
    );
    store.Add(order);
    await store.SaveAsync();
    await hub.BroadcastAsync(JsonSerializer.Serialize(store.GetAll()));
    return Results.Created($"/api/orders/{order.Id}", order);
});

app.MapPut("/api/orders/{id:guid}/status", async (Guid id, UpdateStatus dto) =>
{
    var updated = store.UpdateStatus(id, dto.Status.Trim());
    if (!updated) return Results.NotFound();
    await store.SaveAsync();
    await hub.BroadcastAsync(JsonSerializer.Serialize(store.GetAll()));
    return Results.NoContent();
});

app.MapPut("/api/orders/{id:guid}/section", async (Guid id, UpdateSection dto) =>
{
    var updated = store.UpdateSection(id, dto.Section.Trim());
    if (!updated) return Results.NotFound();
    await store.SaveAsync();
    await hub.BroadcastAsync(JsonSerializer.Serialize(store.GetAll()));
    return Results.NoContent();
});

app.MapGet("/api/orders.csv", (HttpContext ctx) =>
{
    var orders = store.GetAll();
    var sb = new StringBuilder();
    sb.AppendLine("Id,Name,GradeLevel,Section,ItemOrderType,ItemQuantity,ItemUnitPriceBd,ItemLineTotalBd,OrderTotalBd,Status,CreatedAt");
    foreach (var o in orders)
    {
        static string Esc(string s) => "\"" + s.Replace("\"", "\"\"") + "\"";
        foreach (var it in o.Items)
        {
            sb.AppendLine(string.Join(",",
                o.Id,
                Esc(o.Name),
                Esc(o.GradeLevel),
                Esc(o.Section),
                Esc(it.OrderType),
                it.Quantity,
                it.UnitPriceBd.ToString("0.00"),
                it.LineTotalBd.ToString("0.00"),
                o.TotalBd.ToString("0.00"),
                Esc(o.Status),
                o.CreatedAt.ToString("o")
            ));
        }
    }
    ctx.Response.ContentType = "text/csv";
    ctx.Response.Headers.Append("Content-Disposition", $"attachment; filename=orders-{DateTime.UtcNow:yyyyMMdd}.csv");
    return sb.ToString();
});

app.MapGet("/events", async context =>
{
    context.Response.Headers.Append("Content-Type", "text/event-stream");
    context.Response.Headers.Append("Cache-Control", "no-cache");
    context.Response.Headers.Append("Connection", "keep-alive");

    var client = hub.Subscribe();

    // Send initial snapshot
    var initial = JsonSerializer.Serialize(store.GetAll());
    await WriteSseAsync(context.Response, initial, context.RequestAborted);

    try
    {
        await foreach (var message in client.Reader.ReadAllAsync(context.RequestAborted))
        {
            await WriteSseAsync(context.Response, message, context.RequestAborted);
        }
    }
    catch (OperationCanceledException)
    {
        // client disconnected
    }
    finally
    {
        hub.Unsubscribe(client.Id);
    }
});

app.Run();

static async Task WriteSseAsync(HttpResponse response, string data, CancellationToken ct)
{
    var payload = $"data: {data}\n\n";
    await response.Body.WriteAsync(Encoding.UTF8.GetBytes(payload), ct);
    await response.Body.FlushAsync(ct);
}

record NewOrder(string Name, string GradeLevel, string Section, List<NewOrderItem> Items);
record UpdateStatus(string Status);
record UpdateSection(string Section);
record NewOrderItem(string OrderType, int Quantity);

record Order(
    Guid Id,
    string Name,
    string GradeLevel,
    string Section,
    List<OrderItem> Items,
    decimal TotalBd,
    string Status,
    DateTime CreatedAt
);

record OrderItem(
    string OrderType,
    int Quantity,
    decimal UnitPriceBd,
    decimal LineTotalBd
);

class OrderStore
{
    private readonly object _lock = new();
    private readonly List<Order> _orders = new();
    private readonly string _dataDir;
    private readonly string _filePath;

    public OrderStore(IWebHostEnvironment env)
    {
        _dataDir = Path.Combine(env.ContentRootPath, "App_Data");
        _filePath = Path.Combine(_dataDir, "orders.json");
    }

    public IReadOnlyList<Order> GetAll()
    {
        lock (_lock)
        {
            return _orders
                .OrderByDescending(o => o.CreatedAt)
                .ToList();
        }
    }

    public void Add(Order order)
    {
        lock (_lock)
        {
            _orders.Add(order);
        }
    }

    public bool UpdateStatus(Guid id, string status)
    {
        lock (_lock)
        {
            var idx = _orders.FindIndex(o => o.Id == id);
            if (idx < 0) return false;
            var o = _orders[idx];
            _orders[idx] = o with { Status = status };
            return true;
        }
    }

    public bool UpdateSection(Guid id, string section)
    {
        lock (_lock)
        {
            var idx = _orders.FindIndex(o => o.Id == id);
            if (idx < 0) return false;
            var o = _orders[idx];
            _orders[idx] = o with { Section = section };
            return true;
        }
    }

    public async Task LoadAsync()
    {
        if (!Directory.Exists(_dataDir)) Directory.CreateDirectory(_dataDir);
        if (!File.Exists(_filePath))
        {
            await File.WriteAllTextAsync(_filePath, "[]");
            return;
        }

        try
        {
            var json = await File.ReadAllTextAsync(_filePath);
            var data = JsonSerializer.Deserialize<List<Order>>(json);
            if (data is not null)
            {
                lock (_lock)
                {
                    _orders.Clear();
                    _orders.AddRange(data);
                }
                return;
            }
            // Attempt legacy migration
            var legacy = JsonSerializer.Deserialize<List<LegacyOrder>>(json) ?? new List<LegacyOrder>();
            var migrated = legacy.Select(lo =>
            {
                var item = new OrderItem(lo.OrderType ?? "Product", Math.Max(1, lo.Quantity), lo.UnitPriceBd, lo.TotalBd);
                var total = lo.TotalBd > 0 ? lo.TotalBd : item.LineTotalBd;
                return new Order(lo.Id, lo.Name, lo.GradeLevel, lo.Section, new List<OrderItem> { item }, total, lo.Status, lo.CreatedAt);
            }).ToList();
            lock (_lock)
            {
                _orders.Clear();
                _orders.AddRange(migrated);
            }
        }
        catch
        {
            // ignore malformed file; start fresh
        }
    }

    public async Task SaveAsync()
    {
        if (!Directory.Exists(_dataDir)) Directory.CreateDirectory(_dataDir);
        List<Order> snapshot;
        lock (_lock)
        {
            snapshot = _orders.ToList();
        }
        var json = JsonSerializer.Serialize(snapshot, new JsonSerializerOptions { WriteIndented = true });
        await File.WriteAllTextAsync(_filePath, json);
    }
}

class SseHub
{
    private readonly ConcurrentDictionary<Guid, ClientChannel> _clients = new();

    public ClientChannel Subscribe()
    {
        var channel = System.Threading.Channels.Channel.CreateUnbounded<string>();
        var id = Guid.NewGuid();
        var client = new ClientChannel(id, channel);
        _clients[id] = client;
        return client;
    }

    public void Unsubscribe(Guid id)
    {
        _clients.TryRemove(id, out _);
    }

    public async Task BroadcastAsync(string message)
    {
        var tasks = _clients.Values
            .Select(c => c.Writer.WriteAsync(message).AsTask())
            .ToArray();
        await Task.WhenAll(tasks);
    }
}

record ClientChannel(Guid Id, System.Threading.Channels.Channel<string> Channel)
{
    public System.Threading.Channels.ChannelReader<string> Reader => Channel.Reader;
    public System.Threading.Channels.ChannelWriter<string> Writer => Channel.Writer;
}

static class ProductCatalog
{
    private static readonly Dictionary<string, decimal> Prices = new(StringComparer.OrdinalIgnoreCase)
    {
        ["UmaiGod (Honey Soy) - Chicken Wings"] = 1.2m,
        ["Garlic Parmesan - Chicken Wings"] = 1.2m,
        ["Louisiana Hot - Chicken Wings"] = 1.2m,
        ["Buffalo - Chicken Wings"] = 1.2m,
        ["Chicken Tenders (Plain) + Ranch"] = 1.6m,
        ["Combo: 2 pieces Wings + 3 pieces Tenders"] = 2.0m
    };

    public static decimal GetPrice(string orderType)
    {
        if (Prices.TryGetValue(orderType, out var p)) return p;
        // fallback: simple heuristics
        if (orderType.Contains("Wings", StringComparison.OrdinalIgnoreCase)) return 1.2m;
        if (orderType.Contains("Tenders", StringComparison.OrdinalIgnoreCase) && orderType.Contains("Combo", StringComparison.OrdinalIgnoreCase)) return 2.0m;
        if (orderType.Contains("Tenders", StringComparison.OrdinalIgnoreCase)) return 1.6m;
        return 0m;
    }
}

// Legacy shape for migration from single-item orders
class LegacyOrder
{
    public Guid Id { get; set; }
    public string Name { get; set; } = "";
    public string GradeLevel { get; set; } = "";
    public string Section { get; set; } = "";
    public string OrderType { get; set; } = "";
    public int Quantity { get; set; }
    public decimal UnitPriceBd { get; set; }
    public decimal TotalBd { get; set; }
    public string Status { get; set; } = "Pending";
    public DateTime CreatedAt { get; set; }
}
