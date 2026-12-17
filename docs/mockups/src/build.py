"""Assemble phpIDE UI mockup pages and render them to PNG with headless Edge/Chrome.

Usage:  python build.py [path-to-msedge-or-chrome]
Writes  src/<page>.html  and  ../<page>.png
"""
import pathlib, subprocess, sys

SRC = pathlib.Path(__file__).resolve().parent
OUT = SRC.parent
BROWSER = sys.argv[1] if len(sys.argv) > 1 else r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
W, H = 1680, 1050

# ---------------------------------------------------------------- icons
def svg(body):
    return ('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" '
            'stroke-linecap="round" stroke-linejoin="round">' + body + '</svg>')

ICONS = {
    "files": svg('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>'),
    "search": svg('<circle cx="11" cy="11" r="6"/><path d="m20 20-4.5-4.5"/>'),
    "git": svg('<circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="7" r="2"/><path d="M6 7v10M18 9c0 5-7 4-11.5 8.5"/>'),
    "artisan": svg('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m7 9 3 3-3 3M12.5 15H17"/>'),
    "database": svg('<ellipse cx="12" cy="5.5" rx="7" ry="2.8"/><path d="M5 5.5v13c0 1.6 3.1 2.8 7 2.8s7-1.2 7-2.8v-13M5 12c0 1.6 3.1 2.8 7 2.8s7-1.2 7-2.8"/>'),
    "logs": svg('<path d="M4 6h10M4 10h7M4 14h9M4 18h6"/><path d="M14 15h2l1.5-4 2 8 1.5-4H22"/>'),
    "extensions": svg('<rect x="4" y="12" width="8" height="8" rx="1"/><rect x="12" y="12" width="8" height="8" rx="1"/><rect x="4" y="4" width="8" height="8" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1" transform="rotate(12 17.5 6.5)"/>'),
    "claude": svg('<path d="M12 3.5v17M3.5 12h17M6 6l12 12M18 6 6 18"/>'),
    "account": svg('<circle cx="12" cy="9" r="3.5"/><path d="M5 20c1.2-3.5 4-5 7-5s5.8 1.5 7 5"/>'),
    "settings": svg('<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>'),
}

def activity(active, badges=None):
    badges = badges or {}
    top = ["files", "search", "git", "artisan", "database", "logs", "claude"]
    out = []
    for name in top:
        b = f'<span class="badge">{badges[name]}</span>' if name in badges else ""
        out.append(f'<div class="ic{" on" if name == active else ""}">{ICONS[name]}{b}</div>')
    out.append('<div class="spacer"></div>')
    out += [f'<div class="ic">{ICONS["account"]}</div>', f'<div class="ic">{ICONS["settings"]}</div>']
    return "".join(out)

# ---------------------------------------------------------------- shell
SHELL = """<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>{title}</title>
<link rel="stylesheet" href="style.css"></head>
<body><div class="window">
  <div class="titlebar">
    <div class="logo">p</div>
    <div class="menu"><span>File</span><span>Edit</span><span>Selection</span><span>View</span><span>Go</span><span>Run</span><span>Laravel</span><span>Database</span><span>Terminal</span><span>Help</span></div>
    <div class="cmdcenter">&#8981;&nbsp; shop-api &mdash; phpIDE</div>
    <div class="winctl"><span>&#8211;</span><span>&#9633;</span><span>&#10005;</span></div>
  </div>
  <div class="body">
    <nav class="activity">{activity}</nav>
    <aside class="sidebar">{sidebar}</aside>
    <main class="main">{main}</main>
    {aux}
  </div>
  <div class="statusbar">
    <div class="it lar">&#9670; Laravel 12.4 &middot; Sail</div>
    <div class="it">&#5833; main*</div>
    <div class="it">&#8856; 0&nbsp;&nbsp;&#9888; 2</div>
    <div class="it">{status_left}</div>
    <div class="r">
      <div class="it">&#9707; pgsql &middot; local</div>
      <div class="it live">&#9679; Live logs</div>
      <div class="it">PHP 8.4.1</div>
      <div class="it">{status_right}</div>
      <div class="it">UTF-8</div>
    </div>
  </div>
</div></body></html>
"""

def sec(title, body, open_=True, acts=""):
    chev = "&#9662;" if open_ else "&#9656;"
    a = f'<span style="margin-left:auto;margin-right:10px;color:var(--dim);font-weight:400">{acts}</span>' if acts else ""
    return f'<div class="sec"><div class="sec-h"><span class="chev">{chev}</span>{title}{a}</div><div class="tree">{body}</div></div>'

def row(depth, text, tw="", fi="", meta="", cls="", fic=""):
    fi_html = f'<span class="fi" style="color:{fic}">{fi}</span>' if fi else ""
    meta_html = f'<span class="meta">{meta}</span>' if meta else ""
    return f'<div class="row d{depth} {cls}"><span class="tw">{tw}</span>{fi_html}<span>{text}</span>{meta_html}</div>'

O, C = "&#9662;", "&#9656;"  # open / closed twisties
PHP, BLADE, FOLDER = ("php", "#9d8cff"), ("B", "#ff8a5b"), ("", "")

def php(depth, name, cls=""):
    return row(depth, name, fi="php", fic="#9d8cff", cls=cls)

def code_block(lines, start=1):
    """lines: list of html strings; a tuple ('lens', html) inserts a code lens without a number."""
    g, l, n = [], [], start
    for item in lines:
        if isinstance(item, tuple):
            g.append("&nbsp;")
            l.append(f'<div class="lens">{item[1]}</div>')
        else:
            cls = ""
            if item.startswith("@cur@"):
                cls, item = ' class="cur"', item[5:]
            g.append(str(n))
            l.append(f"<div{cls}>{item or '&nbsp;'}</div>")
            n += 1
    return f'<div class="gutter">{"<br>".join(g)}</div><div class="lines">{"".join(l)}</div>'

def lv(level):
    return f'<span class="lv {level}">{level.upper()}</span>'

# ================================================================= PAGE 1
p1_sidebar = '<div class="sb-title">Explorer<span class="acts">+ &#10227; &#8943;</span></div>' + sec(
    "SHOP-API",
    row(0, "app", O) + row(1, "Enums", C) + row(1, "Http", O) + row(2, "Controllers", O)
    + php(3, "Controller.php") + php(3, "CustomerController.php") + php(3, "OrderController.php", "sel")
    + php(3, "ProductController.php") + row(2, "Middleware", C) + row(2, "Requests", C)
    + row(1, "Jobs", C) + row(1, "Models", O) + php(2, "Customer.php") + php(2, "Order.php")
    + php(2, "OrderItem.php") + php(2, "Product.php") + php(2, "Store.php") + php(2, "User.php")
    + row(1, "Providers", C) + row(0, "bootstrap", C) + row(0, "config", C) + row(0, "database", C)
    + row(0, "resources", O) + row(1, "views", O) + row(2, "orders", O)
    + row(3, "index.blade.php", fi="B", fic="#ff8a5b") + row(3, "show.blade.php", fi="B", fic="#ff8a5b")
    + row(0, "routes", C) + row(0, "storage", C) + row(0, "tests", C)
    + row(0, ".env", fi="&#9881;", fic="#8a919e") + row(0, "artisan", fi="&gt;_", fic="#8a919e")
    + row(0, "composer.json", fi="{}", fic="#f2cc60"),
) + sec("Outline", "", False) + sec("Timeline", "", False)

p1_code = code_block([
    '<span class="k">&lt;?php</span>',
    "",
    '<span class="k">namespace</span> <span class="t">App\\Http\\Controllers</span>;',
    "",
    '<span class="k">use</span> <span class="t">App\\Models\\Order</span>;',
    '<span class="k">use</span> <span class="t">Illuminate\\Http\\Request</span>;',
    "",
    '<span class="k">class</span> <span class="t">OrderController</span> <span class="k">extends</span> <span class="t">Controller</span>',
    "{",
    ("lens", "&nbsp;&nbsp;&nbsp;&nbsp;<b>GET /orders</b> &middot; orders.index &middot; middleware: web, auth &middot; 3 usages"),
    '    <span class="k">public function</span> <span class="f">index</span>(<span class="t">Request</span> <span class="v">$request</span>)',
    "    {",
    '        <span class="v">$orders</span> = <span class="t">Order</span>::<span class="f">query</span>()',
    '            -&gt;<span class="f">with</span>(<span class="s">\'customer\'</span>, <span class="s">\'items.product\'</span>)',
    '@cur@            -&gt;<span class="f">where</span>(<span class="s">\'st<span class="caret"></span>\'</span>)',
    '            -&gt;<span class="f">latest</span>()',
    '            -&gt;<span class="f">paginate</span>(<span class="n">25</span>);',
    "",
    '        <span class="k">return</span> <span class="f">view</span>(<span class="s">\'orders.index\'</span>, <span class="f">compact</span>(<span class="s">\'orders\'</span>));',
    "    }",
    "",
    ("lens", "&nbsp;&nbsp;&nbsp;&nbsp;<b>GET /orders/{order}</b> &middot; orders.show &middot; middleware: web, auth"),
    '    <span class="k">public function</span> <span class="f">show</span>(<span class="t">Order</span> <span class="v">$order</span>)',
    "    {",
    '        <span class="k">return</span> <span class="f">view</span>(<span class="s">\'orders.show\'</span>, [',
    '            <span class="s">\'order\'</span> =&gt; <span class="v">$order</span>-&gt;<span class="f">load</span>(<span class="s">\'items\'</span>),',
    "        ]);",
    "    }",
    "}",
])

def sug(kind, letter, name, typ, sel=False):
    return (f'<div class="it{" sel" if sel else ""}"><span class="ki {kind}">{letter}</span>'
            f'<span class="nm">{name}</span><span class="ty">{typ}</span></div>')

p1_suggest = (
    '<div class="suggest" style="top:323px;left:250px">'
    '<div class="list">'
    + sug("col", "C", "<b>st</b>atus", "varchar(32)", True)
    + sug("col", "C", "<b>st</b>ore_id", "bigint")
    + sug("col", "C", "<b>s</b>hipped_a<b>t</b>", "timestamp?")
    + sug("col", "C", "<b>s</b>ubto<b>t</b>al_cents", "integer")
    + sug("col", "C", "<b>s</b>hipping_<b>t</b>otal_cents", "integer")
    + sug("col", "C", "cu<b>st</b>omer_id", "bigint")
    + '</div><div class="doc"><h4>orders.status</h4>'
    'Column on table <code>orders</code> for model <code>App\\Models\\Order</code>.'
    '<div class="kv"><span>type</span><span><code>varchar(32)</code> not null</span>'
    '<span>default</span><span><code>\'pending\'</code></span>'
    '<span>cast</span><span><code>OrderStatus</code> (enum)</span>'
    '<span>index</span><span><code>orders_status_index</code></span>'
    '<span>source</span><span>pgsql &middot; local (live)</span></div></div></div>'
)

def logrow(tm, level, ch, msg, src="", rep="", sel=False):
    return (f'<div class="lr{" sel" if sel else ""}"><span class="tm">{tm}</span><span>{lv(level)}</span>'
            f'<span class="ch">{ch}</span><span class="msg">{msg}</span><span class="req">{src}</span>'
            f'<span class="rep">{rep}</span></div>')

p1_main = (
    '<div class="tabs"><div class="tab on"><span style="color:#9d8cff;font:700 9px var(--mono)">php</span>OrderController.php<span class="x">&#10005;</span></div>'
    '<div class="tab"><span style="color:#9d8cff;font:700 9px var(--mono)">php</span>Order.php</div>'
    '<div class="tab"><span style="color:#ff8a5b;font:700 9px var(--mono)">B</span>index.blade.php</div>'
    '<div class="tab"><span style="color:#9d8cff;font:700 9px var(--mono)">php</span>web.php</div></div>'
    '<div class="crumbs">app &rsaquo; Http &rsaquo; Controllers &rsaquo; OrderController.php &rsaquo; <span style="color:var(--text)">index</span></div>'
    f'<div class="code" style="padding-top:8px">{p1_code}{p1_suggest}</div>'
    '<div class="panel" style="height:292px">'
    '<div class="ptabs"><div class="ptab">Problems <span class="cnt grey">2</span></div><div class="ptab">Output</div>'
    '<div class="ptab">Terminal</div><div class="ptab on">Laravel Logs <span class="cnt">3</span></div><div class="ptab">Artisan</div>'
    '<div class="r"><span>&#8943;</span><span>&#8963;</span><span>&#10005;</span></div></div>'
    '<div class="toolbar"><span class="chip on"><span class="dot" style="background:var(--green)"></span>Live bridge</span>'
    '<span class="chip">File &middot; laravel-2026-12-17.log</span><span class="sep"></span>'
    '<span class="chip on">All levels &#9662;</span><span class="chip">Channel: all &#9662;</span>'
    '<span class="input" style="width:260px">&#8981; Filter (text or /regex/)</span><span class="grow"></span>'
    '<span class="btn ghost">&#10074;&#10074; Pause</span><span class="btn ghost">Clear</span></div>'
    '<div class="logs">'
    + logrow("14:32:07.412", "error", "local", 'Illuminate\\Database\\QueryException: SQLSTATE[42703]: Undefined column: column "stauts" does not exist', "OrderController.php:14", '<span class="x3">&times;3</span>', True)
    + logrow("14:32:07.401", "info", "local", 'Listing orders {"store_id":7,"filters":{"status":"pending"}}', "OrderController.php:12")
    + logrow("14:31:41.930", "warning", "local", "Mail transport slow response (1,284 ms) for SendOrderConfirmation", "SendOrderConfirmation.php:41")
    + logrow("14:31:41.205", "info", "local", "Order #10482 marked as paid via payment_intent.succeeded", "StripeWebhookController.php:58")
    + logrow("14:31:40.977", "notice", "local", "Inventory below threshold for SKU TEE-BLK-M (3 left)", "ReserveStock.php:33")
    + logrow("14:31:12.044", "debug", "local", "Cache miss orders:stats:2026-12-17 &mdash; recomputing", "OrderStats.php:20")
    + '</div></div>'
)

p1_aux = (
    '<aside class="aux"><div class="sb-title">Claude Code<span class="acts">+ &#8943;</span></div>'
    '<div style="padding:0 16px 8px;color:var(--dim);font-size:11px"><span style="color:var(--green)">&#9679;</span> claude CLI &middot; connected to phpIDE &middot; shop-api</div>'
    '<div class="chat">'
    '<div class="bubble me">Why is /orders throwing a 500? Check the Laravel log.</div>'
    '<div class="toolcall"><span class="ok">&#10003;</span>Read storage/logs/laravel-2026-12-17.log</div>'
    '<div class="toolcall"><span class="ok">&#10003;</span>Read app/Http/Controllers/OrderController.php</div>'
    '<div class="bubble ai">The latest error is a <code>QueryException</code>: Postgres has no column <code>stauts</code>. '
    'It comes from the <code>where()</code> call on line 14 of <code>OrderController</code>, which has a typo. '
    'The <code>orders</code> table has a <code>status</code> column. Suggested fix:</div>'
    '<div class="diff"><div class="fh">OrderController.php</div>'
    '<div class="del">-  -&gt;where(\'stauts\', $request-&gt;status)</div>'
    '<div class="add">+  -&gt;where(\'status\', $request-&gt;status)</div></div>'
    '<div class="bubble ai" style="color:var(--muted)">Accept the edit, or retype the column &mdash; completion lists the real columns. Then reload /orders and watch the Logs panel.</div>'
    '</div><div class="composer"><span style="color:var(--accent);font-family:var(--mono)">&gt;</span> Ask Claude to edit, explain or run&hellip;</div></aside>'
)

# ================================================================= PAGE 2
p2_sidebar = (
    '<div class="sb-title">Laravel Logs<span class="acts">&#10227; &#8943;</span></div>'
    + sec("Sources",
          row(0, '<span class="dot" style="background:var(--green)"></span>&nbsp;Live bridge', meta="127.0.0.1:49213", cls="sel")
          + row(1, '<span class="dim">phpide/laravel-bridge v1.2 &middot; 0 dropped</span>')
          + row(0, "&#128462; laravel-2026-12-17.log", meta="1.2 MB")
          + row(0, "&#128462; laravel-2026-12-16.log", meta="4.8 MB")
          + row(0, "&#128462; worker.log", meta="312 KB")
          + row(0, '<span class="dim">+ Add log file&hellip;</span>'))
    + sec("Levels",
          row(0, lv("critical"), meta="1") + row(0, lv("error"), meta="3") + row(0, lv("warning"), meta="2")
          + row(0, lv("notice"), meta="1") + row(0, lv("info"), meta="7") + row(0, lv("debug"), meta="4"))
    + sec("Recent requests",
          row(0, '<span class="mono" style="color:var(--green)">GET</span>&nbsp; /orders', meta='<span style="color:var(--red)">500</span>', cls="sel")
          + row(0, '<span class="mono" style="color:var(--orange)">POST</span> /webhooks/stripe', meta="200")
          + row(0, '<span class="mono" style="color:var(--purple)">JOB</span>&nbsp; SendOrderConfirmation', meta="done")
          + row(0, '<span class="mono" style="color:var(--teal)">CMD</span>&nbsp; schedule:run', meta="0")
          + row(0, '<span class="mono" style="color:var(--purple)">JOB</span>&nbsp; SyncInventory', meta='<span style="color:var(--red)">failed</span>')
          + row(0, '<span class="mono" style="color:var(--green)">GET</span>&nbsp; /products/tee-black', meta="200"))
)

def reqhead(method, uri, rest, cls=""):
    return f'<div class="reqhead"><span class="m {cls}">{method}</span><span class="u">{uri}</span>{rest}</div>'

p2_list = (
    '<div class="logs">'
    + reqhead("GET", "/orders", '<span>orders.index</span><span>&middot; user #42</span><span>&middot; 812 ms</span><span style="color:var(--red)">&middot; 500</span><span style="margin-left:auto" class="mono">req 9f3c&hellip;a1</span>')
    + logrow("14:32:07.388", "debug", "local", "Resolving store context for user #42", "EnsureStoreSelected.php:22")
    + logrow("14:32:07.401", "info", "local", 'Listing orders {"store_id":7,"filters":{"status":"pending"}}', "OrderController.php:12")
    + logrow("14:32:07.412", "error", "local", 'QueryException: SQLSTATE[42703]: Undefined column: column "stauts" does not exist', "OrderController.php:14", '<span class="x3">&times;3</span>', True)
    + reqhead("POST", "/webhooks/stripe", '<span>cashier.webhook</span><span>&middot; 201 ms</span><span>&middot; 200</span><span style="margin-left:auto" class="mono">req 51be&hellip;0c</span>', "post")
    + logrow("14:31:40.902", "info", "local", "Stripe webhook received: payment_intent.succeeded", "StripeWebhookController.php:31")
    + logrow("14:31:40.977", "notice", "local", "Inventory below threshold for SKU TEE-BLK-M (3 left)", "ReserveStock.php:33")
    + logrow("14:31:41.205", "info", "local", "Order #10482 marked as paid", "StripeWebhookController.php:58")
    + reqhead("JOB", "App\\Jobs\\SendOrderConfirmation", '<span>queue default</span><span>&middot; attempt 1</span><span>&middot; 1.4 s</span>')
    + logrow("14:31:41.310", "info", "local", "Sending order confirmation to customer #881", "SendOrderConfirmation.php:29")
    + logrow("14:31:41.930", "warning", "local", "Mail transport slow response (1,284 ms)", "SendOrderConfirmation.php:41")
    + reqhead("CMD", "schedule:run", '<span>exit 0</span><span>&middot; 0.9 s</span>')
    + logrow("14:31:00.114", "debug", "local", "Running scheduled command: orders:expire-pending", "Kernel")
    + logrow("14:31:00.871", "info", "local", "Expired 4 pending orders older than 24h", "ExpirePendingOrders.php:37")
    + reqhead("JOB", "App\\Jobs\\SyncInventory", '<span>queue inventory</span><span>&middot; attempt 3 of 3</span><span style="color:var(--red)">&middot; failed</span>')
    + logrow("14:29:12.553", "critical", "local", "RedisException: Connection refused [tcp://redis:6379]", "SyncInventory.php:52")
    + logrow("14:29:12.560", "warning", "local", "Job App\\Jobs\\SyncInventory released back to queue (attempt 3)", "Worker.php")
    + reqhead("GET", "/products/tee-black", '<span>products.show</span><span>&middot; 64 ms</span><span>&middot; 200</span>')
    + logrow("14:28:55.019", "debug", "local", "Cache hit product:tee-black", "ProductController.php:24")
    + '</div>'
)

def frame(no, loc, fn, app=False):
    return (f'<div class="frame{" app" if app else ""}"><span class="no">#{no}</span>'
            f'<span><span class="loc">{loc}</span><span class="fn">{fn}</span></span></div>')

p2_detail = (
    '<div class="detail">'
    '<div class="dh"><div class="top">' + lv("error") + '<span>local</span><span>&middot;</span><span class="mono">2026-12-17 14:32:07.412</span>'
    '<span class="x3" style="margin-left:auto">&times;3 in 2 min</span></div>'
    '<h3>Illuminate\\Database\\QueryException</h3>'
    '<p>SQLSTATE[42703]: Undefined column: 7 ERROR: column "stauts" does not exist<br>'
    'LINE 1: select count(*) as aggregate from "orders" where "stauts" = $1</p>'
    '<div style="display:flex;gap:8px;margin-top:12px"><span class="btn primary">Open OrderController.php:14</span>'
    '<span class="btn">Copy as Markdown</span><span class="btn">Copy JSON</span><span class="btn ghost">&#8943;</span></div></div>'
    '<div class="dsec"><h5>Request<span style="text-transform:none;letter-spacing:0;color:var(--blue)">Show all 3 entries &rsaquo;</span></h5><div class="kvg">'
    '<span>method / uri</span><span class="mono">GET /orders?status=pending</span>'
    '<span>route</span><span class="mono">orders.index &rarr; OrderController@index</span>'
    '<span>user</span><span class="mono">#42 (ana@shop.test)</span>'
    '<span>request id</span><span class="mono">9f3c2e71-04d8-4b7a-a1</span></div></div>'
    '<div class="dsec"><h5>Context</h5><pre class="json">{\n'
    '  <span class="p">"connection"</span>: <span class="s">"pgsql"</span>,\n'
    '  <span class="p">"sql"</span>: <span class="s">"select count(*) as aggregate from \\"orders\\" where \\"stauts\\" = ?"</span>,\n'
    '  <span class="p">"bindings"</span>: [<span class="s">"pending"</span>],\n'
    '  <span class="p">"store_id"</span>: <span class="n">7</span>\n}</pre></div>'
    '<div class="dsec" style="border:0"><h5>Stack trace<span style="text-transform:none;letter-spacing:0;color:var(--blue)">Show vendor frames</span></h5>'
    + frame(0, "app/Http/Controllers/OrderController.php:14", "App\\Http\\Controllers\\OrderController->index()", True)
    + '<div class="vend">&#9656; 14 vendor frames (Illuminate\\Database, Illuminate\\Pagination)</div>'
    + frame(15, "app/Http/Middleware/EnsureStoreSelected.php:22", "App\\Http\\Middleware\\EnsureStoreSelected->handle()", True)
    + '<div class="vend">&#9656; 31 vendor frames (Illuminate\\Pipeline, Illuminate\\Routing)</div>'
    + frame(47, "public/index.php:17", "Illuminate\\Foundation\\Application->handleRequest()")
    + '</div></div>'
)

p2_main = (
    '<div class="panel" style="flex:1;border-top:0">'
    '<div class="ptabs" style="border-bottom:1px solid var(--border)"><div class="ptab">Problems <span class="cnt grey">2</span></div><div class="ptab">Output</div>'
    '<div class="ptab">Terminal</div><div class="ptab on">Laravel Logs <span class="cnt">3</span></div><div class="ptab">Artisan</div>'
    '<div class="r"><span>&#8943;</span><span>&#8964;</span><span>&#10005;</span></div></div>'
    '<div class="toolbar"><span class="chip on"><span class="dot" style="background:var(--green)"></span>Live bridge &middot; connected</span>'
    '<span class="sep"></span><span class="chip on">Group by request</span><span class="chip">Flat</span><span class="sep"></span>'
    '<span class="chip">&ge; Debug &#9662;</span><span class="chip">Channel: all &#9662;</span><span class="chip">Last 15 min &#9662;</span>'
    '<span class="input" style="width:280px">&#8981; Filter (text or /regex/)</span><span class="grow"></span>'
    '<span class="btn ghost">&#10074;&#10074; Pause</span><span class="btn ghost">&#8595; Latest</span><span class="btn ghost">Clear view</span></div>'
    f'<div style="flex:1;display:flex;min-height:0">{p2_list}{p2_detail}</div></div>'
)

# ================================================================= PAGE 3
def conn(name, tags, meta="", cls="", tw=C, depth=0):
    return row(depth, f'{name}{tags}', tw, meta=meta, cls=cls)

p3_sidebar = (
    '<div class="sb-title">Database<span class="acts">+ &#10227; &#8943;</span></div>'
    + sec("Connections",
          conn('<span style="color:var(--blue)">&#9707;</span> pgsql', '<span class="tag local">LOCAL</span><span class="tag env">.env</span>', tw=O)
          + row(1, "shop", O, meta="db")
          + row(2, "public", O, meta="schema")
          + row(3, "Tables", O, meta="14")
          + row(4, "customers", C, fi="&#9638;", fic="#6cb6ff")
          + row(4, "order_items", C, fi="&#9638;", fic="#6cb6ff")
          + row(4, "orders", C, fi="&#9638;", fic="#6cb6ff", cls="sel")
          + row(4, "products", C, fi="&#9638;", fic="#6cb6ff")
          + row(4, "stores", C, fi="&#9638;", fic="#6cb6ff")
          + row(4, "users", C, fi="&#9638;", fic="#6cb6ff")
          + row(4, '<span class="dim">8 more&hellip;</span>')
          + row(3, "Views", C, meta="2") + row(3, "Materialized views", C, meta="1")
          + row(3, "Functions", C, meta="3") + row(3, "Sequences", C, meta="14") + row(3, "Types", C, meta="2")
          + conn('<span style="color:var(--blue)">&#9707;</span> pgsql', '<span class="tag staging">STAGING</span>', meta="ssh")
          + conn('<span style="color:var(--blue)">&#9707;</span> pgsql', '<span class="tag prod">PROD</span>', meta="&#128274; read-only")
          + conn('<span style="color:var(--red)">&#9670;</span> redis', '<span class="tag local">LOCAL</span><span class="tag env">.env</span>', meta="db 0")
          + conn('<span style="color:var(--teal)">&#9638;</span> sqlite', '<span class="tag local">LOCAL</span>', meta="database.sqlite")
          + conn('<span style="color:var(--yellow)">&#9649;</span> lmdb', '<span class="tag local">LOCAL</span>', meta="storage/lmdb"))
    + sec("Saved queries",
          row(0, "&#128462; unfulfilled-orders.sql") + row(0, "&#128462; daily-revenue.sql") + row(0, "&#128462; top-customers.sql"))
    + sec("History", "", False)
)

p3_code = code_block([
    '<span class="c">-- Paid orders waiting to ship, newest first</span>',
    '<span class="k">select</span> o.id, o.number, s.name <span class="k">as</span> store, o.status,',
    '       o.total_cents / <span class="n">100.0</span> <span class="k">as</span> total, o.created_at',
    '<span class="k">from</span> orders o',
    '<span class="k">join</span> stores s <span class="k">on</span> s.id = o.store_id',
    '<span class="k">where</span> o.status = <span class="s">\'paid\'</span>',
    '  <span class="k">and</span> o.shipped_at <span class="k">is null</span>',
    '<span class="k">order by</span> o.created_at <span class="k">desc</span>',
    '<span class="k">limit</span> <span class="n">100</span>;',
])

ORDERS = [
    (10482, "SO-10482", "Downtown", "paid", "84.50", "2026-12-17 14:31:41"),
    (10479, "SO-10479", "Downtown", "paid", "129.00", "2026-12-17 13:58:02"),
    (10476, "SO-10476", "Airport", "paid", "22.90", "2026-12-17 13:12:47"),
    (10471, "SO-10471", "Online", "paid", "310.25", "2026-12-17 11:40:19"),
    (10468, "SO-10468", "Online", "paid", "57.00", "2026-12-17 10:05:33"),
    (10463, "SO-10463", "Airport", "paid", "18.40", "2026-12-17 09:22:10"),
    (10455, "SO-10455", "Downtown", "paid", "96.75", "2026-12-16 18:47:56"),
    (10451, "SO-10451", "Online", "paid", "143.10", "2026-12-16 17:03:29"),
    (10447, "SO-10447", "Online", "paid", "64.00", "2026-12-16 15:16:04"),
    (10440, "SO-10440", "Downtown", "paid", "39.99", "2026-12-16 12:58:41"),
    (10436, "SO-10436", "Airport", "paid", "211.60", "2026-12-16 10:30:12"),
]

def grid(cols, rows, sel=-1, nums=()):
    th = '<th class="rn" style="background:var(--side)"></th>' + "".join(f"<th>{c}<small>{t}</small></th>" for c, t in cols)
    body = ""
    for i, r in enumerate(rows):
        tds = ""
        for j, v in enumerate(r):
            if v is None:
                tds += '<td class="null">NULL</td>'
            elif j in nums:
                tds += f'<td class="num">{v}</td>'
            else:
                tds += f"<td>{v}</td>"
        body += f'<tr{" class=\"sel\"" if i == sel else ""}><td class="rn">{i + 1}</td>{tds}</tr>'
    return f'<table class="grid"><thead><tr>{th}</tr></thead><tbody>{body}</tbody></table>'

p3_rows = [(a, b, c, f'<span class="pill paid">{d}</span>', e, f) for a, b, c, d, e, f in ORDERS]
p3_main = (
    '<div class="tabs"><div class="tab on"><span style="color:var(--yellow);font:700 9px var(--mono)">SQL</span>unfulfilled-orders.sql<span class="x">&#10005;</span></div>'
    '<div class="tab"><span style="color:#6cb6ff">&#9638;</span>orders</div>'
    '<div class="tab"><span style="color:var(--red)">&#9670;</span>redis &middot; local</div></div>'
    '<div class="toolbar"><span class="chip on"><span style="color:var(--blue)">&#9707;</span> pgsql &middot; local (Sail) &#9662;</span>'
    '<span class="chip">shop.public &#9662;</span><span class="sep"></span>'
    '<span class="btn primary">&#9654; Run <span style="font-weight:400;opacity:.7">Ctrl+Enter</span></span>'
    '<span class="btn">Run selection</span><span class="btn">Explain</span><span class="btn ghost" style="opacity:.45">&#9632; Cancel</span>'
    '<span class="grow"></span><span class="chip">Auto-commit</span><span class="chip">Read-only: off</span></div>'
    f'<div class="code" style="flex:none;height:220px;padding-top:8px">{p3_code}</div>'
    '<div class="panel" style="flex:1">'
    '<div class="ptabs" style="border-bottom:1px solid var(--border)"><div class="ptab on">Result 1 <span class="cnt grey">37</span></div><div class="ptab">Messages</div><div class="ptab">Explain</div>'
    '<div class="r" style="font-size:12px;align-items:center"><span style="color:var(--green)">&#10003; 37 rows &middot; 41 ms</span>'
    '<span class="btn ghost">Export &#9662;</span><span class="btn ghost">Copy as &#9662;</span></div></div>'
    '<div class="toolbar" style="height:34px"><span class="input" style="width:340px">&#8981; Filter rows: e.g. store = \'Online\'</span>'
    '<span class="grow"></span><span style="color:var(--dim);font-size:12px">Page 1 of 1 &middot; 100 rows / page</span></div>'
    '<div style="flex:1;overflow:hidden">'
    + grid([("id", "int8"), ("number", "varchar"), ("store", "varchar"), ("status", "varchar"), ("total", "numeric"), ("created_at", "timestamp")],
           p3_rows, sel=0, nums=(0, 4))
    + '</div></div>'
)

p3_aux = (
    '<aside class="aux" style="width:330px"><div class="sb-title">Table &middot; orders<span class="acts">&#8943;</span></div>'
    '<div style="padding:0 18px 12px;color:var(--muted);font-size:12px">Model <span class="inl">App\\Models\\Order</span> &middot; 10,482 rows (est.)</div>'
    '<div class="dsec" style="padding-top:4px"><h5>Columns</h5><div class="kvg" style="grid-template-columns:120px 1fr">'
    '<span class="mono" style="color:var(--text)">id</span><span class="mono">bigint &middot; pk</span>'
    '<span class="mono" style="color:var(--text)">number</span><span class="mono">varchar(20) &middot; unique</span>'
    '<span class="mono" style="color:var(--text)">store_id</span><span class="mono">bigint &rarr; stores.id</span>'
    '<span class="mono" style="color:var(--text)">customer_id</span><span class="mono">bigint &rarr; customers.id</span>'
    '<span class="mono" style="color:var(--text)">status</span><span class="mono">varchar(32) = \'pending\'</span>'
    '<span class="mono" style="color:var(--text)">subtotal_cents</span><span class="mono">integer</span>'
    '<span class="mono" style="color:var(--text)">total_cents</span><span class="mono">integer</span>'
    '<span class="mono" style="color:var(--text)">shipped_at</span><span class="mono">timestamp? </span>'
    '<span class="mono" style="color:var(--text)">created_at</span><span class="mono">timestamp?</span>'
    '<span class="mono" style="color:var(--text)">updated_at</span><span class="mono">timestamp?</span></div></div>'
    '<div class="dsec"><h5>Indexes</h5><div class="mono" style="font-size:12px;line-height:1.8;color:var(--muted)">'
    'orders_pkey (id)<br>orders_number_unique (number)<br>orders_status_index (status)<br>orders_store_id_created_at_index</div></div>'
    '<div class="dsec"><h5>Eloquent relationships</h5><div class="mono" style="font-size:12px;line-height:1.8;color:var(--muted)">'
    '<span style="color:var(--purple)">belongsTo</span> store &rarr; Store<br><span style="color:var(--purple)">belongsTo</span> customer &rarr; Customer<br>'
    '<span style="color:var(--purple)">hasMany</span> items &rarr; OrderItem</div></div>'
    '<div style="padding:14px 18px;display:flex;gap:8px"><span class="btn">Open model</span><span class="btn">Show DDL</span><span class="btn">Migrations</span></div></aside>'
)

# ================================================================= PAGE 4
p4_sidebar = (
    '<div class="sb-title">Database<span class="acts">+ &#10227; &#8943;</span></div>'
    + sec("Connections",
          conn('<span style="color:var(--blue)">&#9707;</span> pgsql', '<span class="tag local">LOCAL</span>')
          + conn('<span style="color:var(--red)">&#9670;</span> redis', '<span class="tag local">LOCAL</span><span class="tag env">.env</span>', meta="db 0 &#9662;", tw=O)
          + row(1, '<span class="dim">prefix</span> <span class="mono" style="font-size:12px">laravel_database_</span>', meta="hidden")
          + row(1, '<span class="input" style="height:22px;width:220px">&#8981; Pattern: *</span>')
          + row(1, "queues", O, meta="4")
          + row(2, "default", fi="L", fic="#6cb6ff", meta='<span class="ty">LIST</span> 14', cls="sel")
          + row(2, "default:delayed", fi="Z", fic="#c79bff", meta='<span class="ty">ZSET</span> 3')
          + row(2, "default:reserved", fi="Z", fic="#c79bff", meta='<span class="ty">ZSET</span> 1')
          + row(2, "mail", fi="L", fic="#6cb6ff", meta='<span class="ty">LIST</span> 2')
          + row(1, "cache", O, meta="1,204")
          + row(2, "orders:stats", C, meta="31")
          + row(2, "product", C, meta="1,150")
          + row(2, "settings", C, meta="23")
          + row(1, "session", C, meta="342")
          + row(1, "throttle", C, meta="12")
          + row(1, '<span class="dim">Loaded 1,566 of ~1,566 keys (SCAN)</span>')
          + conn('<span style="color:var(--teal)">&#9638;</span> sqlite', '<span class="tag local">LOCAL</span>')
          + conn('<span style="color:var(--yellow)">&#9649;</span> lmdb', '<span class="tag local">LOCAL</span>'))
)

JOBS = [
    ("App\\Jobs\\SendOrderConfirmation", "1", "14:31:41", "e1b4&hellip;7c02"),
    ("App\\Jobs\\ReserveStock", "1", "14:31:41", "0f9a&hellip;b311"),
    ("App\\Notifications\\OrderShipped", "1", "14:30:02", "77d0&hellip;4e9a"),
    ("App\\Jobs\\GenerateInvoicePdf", "2", "14:28:47", "c3a1&hellip;90fe"),
    ("App\\Jobs\\SyncInventory", "1", "14:27:15", "a40e&hellip;12cd"),
    ("App\\Jobs\\SendOrderConfirmation", "1", "14:22:09", "5bd2&hellip;e811"),
    ("App\\Listeners\\UpdateCustomerStats", "1", "14:20:33", "9e7f&hellip;3a40"),
]

p4_main = (
    '<div class="tabs"><div class="tab"><span style="color:var(--yellow);font:700 9px var(--mono)">SQL</span>unfulfilled-orders.sql</div>'
    '<div class="tab on"><span style="color:var(--red)">&#9670;</span>redis &middot; local<span class="x">&#10005;</span></div></div>'
    '<div style="padding:16px 20px 12px;border-bottom:1px solid var(--border)">'
    '<div style="display:flex;align-items:center;gap:12px"><span class="ty" style="margin:0;font-size:11px;padding:1px 6px;color:var(--blue)">LIST</span>'
    '<span class="mono" style="font-size:17px">queues:default</span><span class="chip">Laravel queue</span><span class="grow"></span>'
    '<span class="btn">&#10227; Refresh</span><span class="btn">+ Push item</span><span class="btn danger">Delete key</span></div>'
    '<div style="display:flex;gap:22px;margin-top:10px;color:var(--muted);font-size:12px"><span>Length <b style="color:var(--text)">14</b></span>'
    '<span>TTL <b style="color:var(--text)">none</b> <span style="color:var(--blue)">set&hellip;</span></span><span>Memory <b style="color:var(--text)">18.2 KB</b></span>'
    '<span>Full key <span class="mono" style="color:var(--text)">laravel_database_queues:default</span></span></div></div>'
    '<div class="toolbar"><span class="chip on">Decoded jobs</span><span class="chip">Raw</span><span class="sep"></span>'
    '<span class="input" style="width:300px">&#8981; Filter by job class</span><span class="grow"></span>'
    '<span style="color:var(--dim);font-size:12px">Showing 1&ndash;7 of 14</span></div>'
    '<div style="flex:1;display:flex;min-height:0"><div style="flex:1;overflow:hidden">'
    + grid([("job", "displayName"), ("attempts", ""), ("pushed", ""), ("uuid", "")],
           JOBS, sel=0, nums=(1,))
    + '</div>'
    '<div class="detail" style="width:520px"><div class="dsec" style="padding-top:14px"><h5>Payload &middot; item 0<span style="text-transform:none;letter-spacing:0;color:var(--muted)">JSON &middot; command: PHP serialized &rarr; decoded</span></h5>'
    '<pre class="json">{\n'
    '  <span class="p">"uuid"</span>: <span class="s">"e1b4c9d2-&hellip;-7c02"</span>,\n'
    '  <span class="p">"displayName"</span>: <span class="s">"App\\\\Jobs\\\\SendOrderConfirmation"</span>,\n'
    '  <span class="p">"job"</span>: <span class="s">"Illuminate\\\\Queue\\\\CallQueuedHandler@call"</span>,\n'
    '  <span class="p">"maxTries"</span>: <span class="n">3</span>,\n'
    '  <span class="p">"timeout"</span>: <span class="n">60</span>,\n'
    '  <span class="p">"attempts"</span>: <span class="n">1</span>,\n'
    '  <span class="p">"data"</span>: {\n'
    '    <span class="p">"commandName"</span>: <span class="s">"App\\\\Jobs\\\\SendOrderConfirmation"</span>,\n'
    '    <span class="p">"command"</span>: <span class="c">// decoded from serialize()</span>\n'
    '      <span class="t">App\\Jobs\\SendOrderConfirmation</span> {\n'
    '        <span class="v">order</span>: <span class="t">ModelIdentifier</span>(<span class="t">App\\Models\\Order</span>, id: <span class="n">10482</span>),\n'
    '        <span class="v">queue</span>: <span class="s">"default"</span>, <span class="v">delay</span>: <span class="k">null</span>\n'
    '      }\n'
    '  },\n'
    '  <span class="p">"pushedAt"</span>: <span class="s">"1797517901.2051"</span>\n}</pre>'
    '<div style="display:flex;gap:8px;margin-top:12px"><span class="btn">Open SendOrderConfirmation.php</span><span class="btn">Open order #10482</span></div>'
    '</div></div></div>'
    '<div class="panel" style="height:190px">'
    '<div class="ptabs" style="border-bottom:1px solid var(--border)"><div class="ptab on">Redis console</div><div class="ptab">Info</div><div class="ptab">Pub/Sub</div>'
    '<div class="r"><span>&#8943;</span><span>&#10005;</span></div></div>'
    '<div class="term"><span style="color:var(--accent)">redis:0&gt;</span> LLEN queues:default\n'
    '<span style="color:var(--orange)">(integer) 14</span>\n'
    '<span style="color:var(--accent)">redis:0&gt;</span> TTL cache:orders:stats:2026-12-17\n'
    '<span style="color:var(--orange)">(integer) 3241</span>\n'
    '<span style="color:var(--accent)">redis:0&gt;</span> ZRANGE queues:default:delayed 0 -1 WITHSCORES<span class="caret"></span>   '
    '<span style="color:var(--dim)">ZRANGE key start stop [BYSCORE | BYLEX] [REV] [LIMIT offset count] [WITHSCORES]</span></div></div>'
)

# ================================================================= PAGE 5
p5_sidebar = (
    '<div class="sb-title">Artisan<span class="acts">&#10227; &#8943;</span></div>'
    '<div style="padding:0 12px 8px"><div class="input">&#8981; Search 132 commands</div></div>'
    + sec("Favourites",
          row(0, "&#9733; migrate", fi="", meta="") + row(0, "&#9733; route:list") + row(0, "&#9733; optimize:clear"))
    + sec("Commands",
          row(0, "make", O, meta="38")
          + row(1, "make:cast") + row(1, "make:component") + row(1, "make:controller") + row(1, "make:event")
          + row(1, "make:job") + row(1, "make:migration")
          + row(1, "make:model", cls="sel") + row(1, "make:policy") + row(1, "make:request") + row(1, '<span class="dim">28 more&hellip;</span>')
          + row(0, "migrate", C, meta="7") + row(0, "db", C, meta="5") + row(0, "queue", C, meta="14")
          + row(0, "route", C, meta="3") + row(0, "schedule", C, meta="5") + row(0, "app", C, meta="4", fi="", fic="")
          + row(0, '<span style="color:var(--teal)">orders</span>', C, meta="2 custom"))
    + sec("Processes",
          row(0, '<span class="dot" style="background:var(--green)"></span>&nbsp;serve', meta=":8000 &middot; 2h 14m")
          + row(0, '<span class="dot" style="background:var(--green)"></span>&nbsp;queue:work', meta="default,mail")
          + row(0, '<span class="dot" style="background:var(--green)"></span>&nbsp;npm run dev', meta="vite :5173")
          + row(0, '<span class="dot" style="background:var(--dim)"></span>&nbsp;schedule:work', meta="stopped"))
)

def opt(flag, short, desc, on=False):
    s = f"<i>{short}</i>" if short else ""
    return (f'<div class="opt{" on" if on else ""}"><span class="cb">{"&#10003;" if on else ""}</span>'
            f'<div><div class="on1">{flag}{s}</div><div class="d">{desc}</div></div></div>')

p5_main = (
    '<div class="tabs"><div class="tab on"><span style="color:var(--accent)">&gt;_</span>make:model<span class="x">&#10005;</span></div>'
    '<div class="tab"><span style="color:var(--accent)">&gt;_</span>route:list</div></div>'
    '<div class="formwrap">'
    '<div class="fhead"><h2>make:model</h2><span class="chip">make</span><span class="chip">Laravel 12.4</span></div>'
    '<div class="fsub">Create a new Eloquent model class</div>'
    '<div style="display:flex;gap:40px;align-items:flex-end">'
    '<div><div class="flabel">name <b>*</b> <span>The name of the model</span></div>'
    '<div class="field focus">Invoice<span class="caret" style="margin-left:1px"></span></div></div>'
    '<div><div class="flabel">Runtime</div><div class="chip on" style="height:34px;border-radius:6px">Sail &middot; laravel.test &#9662;</div></div></div>'
    '<div class="flabel" style="margin-top:22px">Options</div><div class="opts">'
    + opt("--migration", "-m", "Create a new migration file for the model", True)
    + opt("--factory", "-f", "Create a new factory for the model", True)
    + opt("--controller", "-c", "Create a new controller for the model", True)
    + opt("--resource", "-r", "Indicates if the controller should be a resource controller", True)
    + opt("--policy", "", "Create a new policy for the model", True)
    + opt("--seed", "-s", "Create a new seeder for the model")
    + opt("--requests", "-R", "Create new form request classes")
    + opt("--api", "", "Indicates if the controller should be an API controller")
    + opt("--pest", "", "Generate an accompanying Pest test")
    + opt("--all", "-a", "Generate a migration, seeder, factory, policy, resource controller and requests")
    + opt("--pivot", "-p", "Indicates if the model should be a custom pivot model")
    + opt("--force", "", "Create the class even if the model already exists")
    + '</div>'
    '<div class="preview"><span class="pr">$</span><span>./vendor/bin/sail artisan make:model <span style="color:var(--green)">Invoice</span> '
    '<span style="color:var(--yellow)">--migration --factory --controller --resource --policy</span></span>'
    '<span class="grow"></span><span class="btn ghost">Copy</span></div>'
    '<div style="display:flex;gap:10px;margin-top:18px"><span class="btn primary" style="height:32px;padding:0 18px">&#9654; Run</span>'
    '<span class="btn" style="height:32px">Run in terminal</span><span class="btn ghost" style="height:32px">&#9734; Add to favourites</span>'
    '<span class="grow"></span><span style="color:var(--dim);font-size:12px;align-self:center">Open created files after run: on</span></div>'
    '</div>'
    '<div class="panel" style="height:262px">'
    '<div class="ptabs" style="border-bottom:1px solid var(--border)"><div class="ptab">Problems</div><div class="ptab">Terminal</div><div class="ptab">Laravel Logs</div>'
    '<div class="ptab on">Artisan</div><div class="r"><span>&#8943;</span><span>&#10005;</span></div></div>'
    '<div class="term"><span style="color:var(--accent)">$</span> sail artisan make:model Invoice --migration --factory --controller --resource --policy\n\n'
    '   <span class="info">INFO</span>  Model [<span class="lnk">app/Models/Invoice.php</span>] created successfully.\n'
    '   <span class="info">INFO</span>  Factory [<span class="lnk">database/factories/InvoiceFactory.php</span>] created successfully.\n'
    '   <span class="info">INFO</span>  Migration [<span class="lnk">database/migrations/2026_12_17_143512_create_invoices_table.php</span>] created successfully.\n'
    '   <span class="info">INFO</span>  Policy [<span class="lnk">app/Policies/InvoicePolicy.php</span>] created successfully.\n'
    '   <span class="info">INFO</span>  Controller [<span class="lnk">app/Http/Controllers/InvoiceController.php</span>] created successfully.\n\n'
    '<span style="color:var(--green)">&#10003; exited 0 &middot; 1.8 s &middot; opened 5 files</span></div></div>'
)

# confirmation dialog shown for a destructive command (overlay on page 5 variant)
p5_dialog = (
    '<div style="position:absolute;inset:36px 0 24px 0;background:rgba(5,6,8,.55);display:grid;place-items:center">'
    '<div style="width:520px;background:var(--side);border:1px solid #3a404c;border-radius:10px;box-shadow:0 24px 60px rgba(0,0,0,.6);padding:22px 24px">'
    '<div style="display:flex;gap:12px;align-items:center"><span style="width:32px;height:32px;border-radius:50%;background:rgba(255,107,107,.18);color:var(--red);display:grid;place-items:center;font-weight:700">!</span>'
    '<span style="font-size:16px;font-weight:600">Run <span class="mono">migrate:fresh</span>?</span></div>'
    '<p style="color:var(--muted);margin:14px 0 10px;line-height:1.55">This drops <b style="color:var(--text)">all tables</b> in '
    '<span class="inl">pgsql &middot; local</span> (database <span class="inl">shop</span>, 14 tables) and runs every migration again. Data cannot be recovered.</p>'
    '<div class="preview" style="margin:0 0 16px;font-size:12.5px"><span class="pr">$</span>./vendor/bin/sail artisan migrate:fresh --seed</div>'
    '<div style="display:flex;gap:10px;justify-content:flex-end"><span class="btn">Cancel</span>'
    '<span class="btn" style="background:var(--red);border-color:var(--red);color:#1a0b0b;font-weight:600">Drop tables and migrate</span></div>'
    '</div></div>'
)

# ================================================================= PAGE 7  (SQLite)
def tbl(depth, name, meta="", cls=""):
    return row(depth, name, C, fi="&#9638;", fic="#5fd4d4", meta=meta, cls=cls)

p7_sidebar = (
    '<div class="sb-title">Database<span class="acts">+ &#10227; &#8943;</span></div>'
    + sec("Connections",
          conn('<span style="color:var(--blue)">&#9707;</span> pgsql', '<span class="tag local">LOCAL</span><span class="tag env">.env</span>')
          + conn('<span style="color:var(--red)">&#9670;</span> redis', '<span class="tag local">LOCAL</span>', meta="db 0")
          + conn('<span style="color:var(--teal)">&#9638;</span> sqlite', '<span class="tag local">LOCAL</span>', meta="WAL", tw=O)
          + row(1, '<span class="dim mono" style="font-size:12px">database/database.sqlite</span>')
          + row(1, "Tables", O, meta="9")
          + tbl(2, "cache", "0") + tbl(2, "cache_locks", "0") + tbl(2, "failed_jobs", "2")
          + tbl(2, "job_batches", "0") + tbl(2, "jobs", "5") + tbl(2, "migrations", "11")
          + tbl(2, "password_reset_tokens", "0") + tbl(2, "sessions", "3")
          + tbl(2, "users", "48", "sel")
          + row(1, "Views", C, meta="0") + row(1, "Indexes", C, meta="7") + row(1, "Triggers", C, meta="0")
          + row(1, '<span class="dim">tests/fixtures/</span>', C, meta="2 files")
          + conn('<span style="color:var(--yellow)">&#9649;</span> lmdb', '<span class="tag local">LOCAL</span>', meta="storage/lmdb"))
    + sec("Saved queries", row(0, "&#128462; unverified-users.sql"))
)

USERS = [
    (41, "Bruno Costa", "bruno@shop.test", "2026-11-02 09:14:22", "$2y$12$Qm1x&hellip;", "2026-11-02 09:12:40"),
    (42, '<span class="edited">Ana Souza-Lima</span>', "ana@shop.test", "2026-11-03 18:40:05", "$2y$12$b9Fv&hellip;", "2026-11-03 18:39:51"),
    (43, "Chen Wei", "chen@shop.test", None, "$2y$12$7rTa&hellip;", "2026-11-08 11:02:17"),
    (44, "Dana Okafor", "dana@shop.test", "2026-11-12 07:55:48", "$2y$12$LwQe&hellip;", "2026-11-12 07:54:03"),
    (45, "Elif Yilmaz", "elif@shop.test", "2026-11-20 15:31:09", "$2y$12$hH2k&hellip;", "2026-11-20 15:30:44"),
    (46, "Femi Adeyemi", "femi@shop.test", None, "$2y$12$Ux0p&hellip;", "2026-12-01 10:16:30"),
    (47, "Greta Lund", "greta@shop.test", "2026-12-09 13:47:52", "$2y$12$Cc5r&hellip;", "2026-12-09 13:46:18"),
    (48, "Hiro Tanaka", "hiro@shop.test", "2026-12-15 20:08:37", "$2y$12$Nn8s&hellip;", "2026-12-15 20:07:55"),
]

p7_main = (
    '<style>.grid td .edited{background:rgba(242,204,96,.16);outline:1px solid rgba(242,204,96,.6);padding:2px 4px;margin:-2px -4px;border-radius:3px;color:var(--yellow)}</style>'
    '<div class="tabs"><div class="tab on"><span style="color:var(--teal)">&#9638;</span>users &middot; sqlite<span class="x">&#10005;</span></div>'
    '<div class="tab"><span style="color:var(--yellow);font:700 9px var(--mono)">SQL</span>unverified-users.sql</div></div>'
    '<div class="toolbar"><span class="chip on"><span style="color:var(--teal)">&#9638;</span> sqlite &middot; database.sqlite &#9662;</span>'
    '<span class="chip on">Data</span><span class="chip">Structure</span><span class="chip">DDL</span><span class="sep"></span>'
    '<span class="input" style="width:360px"><span class="mono" style="color:var(--purple)">WHERE</span>&nbsp; email like \'%@shop.test\'</span>'
    '<span class="input" style="width:200px"><span class="mono" style="color:var(--purple)">ORDER BY</span>&nbsp; id</span>'
    '<span class="grow"></span><span class="btn">+ Row</span><span class="btn">&#10227;</span></div>'
    '<div style="height:32px;flex:none;display:flex;align-items:center;gap:16px;padding:0 14px;border-bottom:1px solid var(--border);font-size:12px;color:var(--muted)">'
    '<span>journal_mode <b class="mono" style="color:var(--text)">wal</b></span><span>foreign_keys <b class="mono" style="color:var(--text)">on</b></span>'
    '<span>busy_timeout <b class="mono" style="color:var(--text)">5000 ms</b></span><span>integrity_check <b style="color:var(--green)">ok</b></span>'
    '<span class="grow"></span><span>Rows 41&ndash;48 of 48 &middot; 2 ms</span></div>'
    '<div style="flex:1;overflow:hidden">'
    + grid([("id", "INTEGER"), ("name", "VARCHAR"), ("email", "VARCHAR"), ("email_verified_at", "DATETIME"),
            ("password", "VARCHAR"), ("created_at", "DATETIME")],
           USERS, sel=1, nums=(0,))
    + '</div>'
    '<div style="flex:none;border-top:1px solid var(--border);background:rgba(242,204,96,.06);height:44px;display:flex;align-items:center;gap:12px;padding:0 14px">'
    '<span class="dot" style="background:var(--yellow)"></span><span><b>1 pending change</b> <span style="color:var(--muted)">&middot; users.name where id = 42</span></span>'
    '<span class="grow"></span><span class="btn ghost">Discard</span><span class="btn">Preview SQL</span><span class="btn primary">Commit</span></div>'
    '<div class="panel" style="height:210px">'
    '<div class="ptabs" style="border-bottom:1px solid var(--border)"><div class="ptab on">Change preview</div><div class="ptab">Messages</div>'
    '<div class="r"><span>&#8943;</span><span>&#10005;</span></div></div>'
    '<div class="term"><span class="k">BEGIN</span>;\n'
    '<span class="k">UPDATE</span> <span class="s">"users"</span> <span class="k">SET</span> <span class="s">"name"</span> = <span class="s">\'Ana Souza-Lima\'</span> <span class="k">WHERE</span> <span class="s">"id"</span> = <span class="n">42</span>;\n'
    '<span class="k">COMMIT</span>;\n\n'
    '<span class="c">-- Runs in one transaction. Rolled back automatically if any statement fails.</span>\n'
    '<span class="c">-- Model App\\Models\\User has no mutator for "name"; the value is written as entered.</span></div></div>'
)

p7_aux = (
    '<aside class="aux" style="width:320px"><div class="sb-title">Database file<span class="acts">&#8943;</span></div>'
    '<div class="dsec" style="padding-top:2px"><div class="kvg" style="grid-template-columns:100px 1fr">'
    '<span>path</span><span class="mono" style="font-size:12px">database/database.sqlite</span>'
    '<span>from</span><span><span class="inl">DB_DATABASE</span> in .env</span>'
    '<span>size</span><span>412 KB</span><span>WAL file</span><span>32 KB &middot; 8 frames</span>'
    '<span>SQLite</span><span>3.46.1</span><span>page size</span><span>4096</span>'
    '<span>opened</span><span>read-write</span></div></div>'
    '<div class="dsec"><h5>Concurrent access</h5><div style="font-size:12.5px;color:var(--muted);line-height:1.55">'
    '<span style="color:var(--green)">&#9679;</span> <span class="mono" style="color:var(--text)">artisan serve</span> and '
    '<span class="mono" style="color:var(--text)">queue:work</span> are using this file.<br>'
    'The IDE holds no lock while idle and takes a write lock only when you commit.</div></div>'
    '<div class="dsec"><h5>Maintenance</h5><div style="display:flex;flex-wrap:wrap;gap:8px">'
    '<span class="btn">Integrity check</span><span class="btn">Foreign key check</span>'
    '<span class="btn">Reopen read-only</span><span class="btn">VACUUM&hellip;</span></div></div>'
    '<div class="dsec" style="border:0"><h5>Eloquent</h5><div class="mono" style="font-size:12px;line-height:1.8;color:var(--muted)">'
    'users &rarr; <span style="color:var(--text)">App\\Models\\User</span><br>'
    'casts: email_verified_at &rarr; datetime,<br>&nbsp;&nbsp;password &rarr; hashed<br>hidden: password, remember_token</div></div></aside>'
)

# ================================================================= PAGE 8  (LMDB)
p8_sidebar = (
    '<div class="sb-title">Database<span class="acts">+ &#10227; &#8943;</span></div>'
    + sec("Connections",
          conn('<span style="color:var(--blue)">&#9707;</span> pgsql', '<span class="tag local">LOCAL</span><span class="tag env">.env</span>')
          + conn('<span style="color:var(--red)">&#9670;</span> redis', '<span class="tag local">LOCAL</span>', meta="db 0")
          + conn('<span style="color:var(--teal)">&#9638;</span> sqlite', '<span class="tag local">LOCAL</span>', meta="WAL")
          + conn('<span style="color:var(--yellow)">&#9649;</span> lmdb', '<span class="tag local">LOCAL</span>', meta="&#128274; read-only", tw=O)
          + row(1, '<span class="dim mono" style="font-size:12px">storage/lmdb/</span>')
          + row(1, "(main)", fi="&#9649;", fic="#f2cc60", meta="5")
          + row(1, "catalog", fi="&#9649;", fic="#f2cc60", meta="1,842", cls="sel")
          + row(1, "price_index", fi="&#9649;", fic="#f2cc60", meta="1,842")
          + row(1, "sessions", fi="&#9649;", fic="#f2cc60", meta="9,311")
          + row(1, "rate_limits", fi="&#9649;", fic="#f2cc60", meta="214"))
    + sec("Environment",
          '<div style="padding:4px 14px 8px 22px"><div class="kvg" style="grid-template-columns:96px 1fr;font-size:12px">'
          '<span>map size</span><span>1.00 GiB</span><span>used</span><span>384 MiB (38%)</span>'
          '<span>page size</span><span>4096</span><span>B-tree depth</span><span>3</span>'
          '<span>entries</span><span>13,214</span><span>readers</span><span>2 of 126</span>'
          '<span>last txn</span><span>88,412</span><span>last page</span><span>98,301</span></div>'
          '<div style="margin:10px 0 0;height:6px;border-radius:3px;background:var(--raised);overflow:hidden">'
          '<div style="width:38%;height:100%;background:var(--yellow)"></div></div></div>')
)

KEYS = [
    ("product:tee-blk-l", "67 B", '{sku: "TEE-BLK-L", name: "Black tee, size L", &hellip;}'),
    ("product:tee-blk-m", "67 B", '{sku: "TEE-BLK-M", name: "Black tee, size M", &hellip;}'),
    ("product:tee-blk-s", "67 B", '{sku: "TEE-BLK-S", name: "Black tee, size S", &hellip;}'),
    ("product:tee-blk-xl", "69 B", '{sku: "TEE-BLK-XL", name: "Black tee, size XL", &hellip;}'),
    ("product:tee-gry-m", "66 B", '{sku: "TEE-GRY-M", name: "Grey tee, size M", &hellip;}'),
    ("product:tee-gry-s", "66 B", '{sku: "TEE-GRY-S", name: "Grey tee, size S", &hellip;}'),
    ("product:tee-wht-l", "67 B", '{sku: "TEE-WHT-L", name: "White tee, size L", &hellip;}'),
    ("product:tee-wht-m", "67 B", '{sku: "TEE-WHT-M", name: "White tee, size M", &hellip;}'),
    ("product:tee-wht-s", "67 B", '{sku: "TEE-WHT-S", name: "White tee, size S", &hellip;}'),
]

HEX = [
    ("00000000", "85 a3 73 6b 75 a9 54 45  45 2d 42 4c 4b 2d 4d a4", "..sku.TEE-BLK-M."),
    ("00000010", "6e 61 6d 65 b1 42 6c 61  63 6b 20 74 65 65 2c 20", "name.Black tee, "),
    ("00000020", "73 69 7a 65 20 4d a5 70  72 69 63 65 cd 07 cf a5", "size M.price...."),
    ("00000030", "73 74 6f 63 6b 03 a7 75  70 64 61 74 65 64 ce 6b", "stock..updated.k"),
    ("00000040", "23 f2 4d", "#.M"),
]
hexdump = "\n".join(f'<span style="color:var(--dim)">{o}</span>  {h:<49} <span style="color:var(--muted)">|{a}|</span>' for o, h, a in HEX)

p8_main = (
    '<div class="tabs"><div class="tab on"><span style="color:var(--yellow)">&#9649;</span>lmdb &rsaquo; catalog<span class="x">&#10005;</span></div></div>'
    '<div style="flex:none;display:flex;align-items:center;gap:12px;padding:0 14px;height:40px;background:rgba(108,182,255,.06);border-bottom:1px solid var(--border);font-size:12.5px">'
    '<span style="color:var(--blue)">&#128274;</span><span><b>Read-only.</b> <span style="color:var(--muted)">Browsing uses read transactions, so the app&rsquo;s writer is never blocked.</span></span>'
    '<span class="grow"></span><span class="btn">Enable write mode&hellip;</span></div>'
    '<div class="toolbar"><span class="input" style="width:300px"><span style="color:var(--dim)">prefix</span>&nbsp; <span class="mono" style="color:var(--text)">product:tee-</span></span>'
    '<span class="input" style="width:230px"><span style="color:var(--dim)">from</span>&nbsp; <span class="mono">&mdash;</span></span>'
    '<span class="input" style="width:230px"><span style="color:var(--dim)">to</span>&nbsp; <span class="mono">&mdash;</span></span><span class="sep"></span>'
    '<span class="chip">Keys: UTF-8 &#9662;</span><span class="chip on">Values: auto (MessagePack) &#9662;</span>'
    '<span class="grow"></span><span class="btn ghost">&#9664; Prev</span><span class="btn ghost">Next &#9654;</span></div>'
    '<div style="flex:1;display:flex;min-height:0"><div style="flex:1;overflow:hidden;display:flex;flex-direction:column">'
    + grid([("key", "utf-8"), ("size", ""), ("value", "msgpack &rarr; preview")], KEYS, sel=1, nums=(1,))
    + '<div style="padding:10px 14px;color:var(--dim);font-size:12px">42 keys match prefix &middot; showing 1&ndash;9 &middot; cursor positioned at '
    '<span class="mono" style="color:var(--muted)">product:tee-blk-l</span> &middot; read txn 88,412</div></div>'
    '<div class="detail" style="width:640px">'
    '<div class="dh"><div class="top"><span class="ty" style="margin:0;color:var(--yellow)">catalog</span><span>67 bytes</span><span>&middot; MessagePack (detected)</span></div>'
    '<h3>product:tee-blk-m</h3>'
    '<div style="display:flex;gap:6px;margin-top:8px"><span class="chip on">Auto</span><span class="chip">UTF-8</span><span class="chip">JSON</span>'
    '<span class="chip">MessagePack</span><span class="chip">PHP serialize</span><span class="chip">Hex</span></div></div>'
    '<div class="dsec"><h5>Decoded value<span style="text-transform:none;letter-spacing:0;color:var(--blue)">Copy JSON</span></h5><pre class="json">{\n'
    '  <span class="p">"sku"</span>: <span class="s">"TEE-BLK-M"</span>,\n'
    '  <span class="p">"name"</span>: <span class="s">"Black tee, size M"</span>,\n'
    '  <span class="p">"price"</span>: <span class="n">1999</span>,\n'
    '  <span class="p">"stock"</span>: <span class="n">3</span>,\n'
    '  <span class="p">"updated"</span>: <span class="n">1797517901</span>  <span class="c">// 2026-12-17 14:31:41 UTC</span>\n}</pre></div>'
    f'<div class="dsec" style="border:0"><h5>Raw bytes</h5><pre class="json" style="font-size:11.5px">{hexdump}</pre></div>'
    '</div></div>'
)

# ================================================================= render
PAGES = [
    ("01-editor-intelligence", "Editor with Eloquent completion, Logs panel and Claude Code", "files", p1_sidebar, p1_main, p1_aux, "", "Ln 14, Col 23", {"logs": 3}),
    ("02-laravel-logs", "Laravel Logs panel (live bridge)", "logs", p2_sidebar, p2_main, "", "", "1,204 entries", {"logs": 3}),
    ("03-database-postgresql", "Database: PostgreSQL query editor", "database", p3_sidebar, p3_main, p3_aux, "", "37 rows &middot; 41 ms", {"logs": 3}),
    ("04-database-redis", "Database: Redis browser with Laravel queue decoding", "database", p4_sidebar, p4_main, "", "", "redis 7.4 &middot; db 0", {"logs": 3}),
    ("05-artisan", "Artisan: command form and output", "artisan", p5_sidebar, p5_main, "", "", "Sail &middot; laravel.test", {"logs": 3}),
    ("06-artisan-confirm", "Artisan: destructive command confirmation", "artisan", p5_sidebar, p5_main, "", "", "Sail &middot; laravel.test", {"logs": 3}),
    ("07-database-sqlite", "Database: SQLite table editor", "database", p7_sidebar, p7_main, p7_aux, "", "sqlite 3.46 &middot; WAL", {"logs": 3}),
    ("08-database-lmdb", "Database: LMDB key browser", "database", p8_sidebar, p8_main, "", "", "lmdb &middot; read-only", {"logs": 3}),
]

for slug, title, active, sidebar, main, aux, sl, sr, badges in PAGES:
    html = SHELL.format(title=f"phpIDE mockup - {title}", activity=activity(active, badges), sidebar=sidebar,
                        main=main, aux=aux, status_left=sl, status_right=sr)
    if slug == "06-artisan-confirm":
        html = html.replace("</div></body>", p5_dialog + "</div></body>")
    src = SRC / f"{slug}.html"
    src.write_text(html, encoding="utf-8")
    png = OUT / f"{slug}.png"
    subprocess.run([BROWSER, "--headless=new", "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=1",
                    f"--window-size={W},{H}", f"--screenshot={png}", src.as_uri()],
                   check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=60)
    print("wrote", png.name)
