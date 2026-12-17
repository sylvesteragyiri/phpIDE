package buffer

import (
	"fmt"
	"strings"
	"testing"
)

func TestAssembleAcrossReads(t *testing.T) {
	b := New(100)
	b.Append([]byte("[2026-12-17 10:00:00] local.INFO: one {\"a\":1}\n[2026-12-17 10:00:01] local.ERROR: boom {\"exception\":\"[object] (E(code: 0): boom at /var/www/html/app/A.php:3)\n"))
	b.Append([]byte("[stacktrace]\n#0 /var/www/html/routes/web.php(5): A->b()\n#1 {main}\n\"} \n"))
	p := b.Query(Query{})
	if p.Total != 2 || p.Counts["info"] != 1 || p.Counts["error"] != 1 {
		t.Fatalf("%+v", p)
	}
	if p.Rows[1].Message != "boom" || !p.Rows[1].Multi || p.Rows[0].Message != "one" || !p.Rows[0].Multi {
		t.Fatalf("rows %+v", p.Rows)
	}
	e := b.Get(p.Rows[1].ID)
	if e == nil || !strings.Contains(e.Details, "#1 {main}") {
		t.Fatalf("entry %+v", e)
	}
}

func TestQueryFiltersAndPaging(t *testing.T) {
	b := New(1000)
	var sb strings.Builder
	for i := range 30 {
		level := []string{"INFO", "WARNING", "ERROR"}[i%3]
		fmt.Fprintf(&sb, "[2026-12-17 10:00:%02d] local.%s: message %d\n", i, level, i)
	}
	sb.WriteString("stray raw line\n") // continuation of the last record
	b.Append([]byte(sb.String()))
	p := b.Query(Query{Levels: []string{"error"}, Offset: 2, Limit: 3})
	if p.Matches != 10 || len(p.Rows) != 3 || p.Rows[0].Message != "message 8" {
		t.Fatalf("levels %+v", p)
	}
	p = b.Query(Query{Text: "MESSAGE 1"})
	if p.Matches != 11 { // 1, 10–19
		t.Fatalf("text %d", p.Matches)
	}
	p = b.Query(Query{Text: "stray"})
	if p.Matches != 1 || p.Rows[0].Message != "message 29" {
		t.Fatalf("details search %+v", p.Rows)
	}
}

func TestRawFirstLineAndLimit(t *testing.T) {
	b := New(5)
	b.Append([]byte("PHP Warning: something\n"))
	for i := range 10 {
		b.Append([]byte(fmt.Sprintf("[2026-12-17 10:00:00] local.DEBUG: m%d\n", i)))
	}
	p := b.Query(Query{})
	if p.Total != 5 || p.Dropped != 6 || p.Rows[0].Message != "m5" || p.Counts["raw"] != 0 || p.Counts["debug"] != 5 {
		t.Fatalf("%+v", p)
	}
	if b.Get(p.Rows[0].ID-1) != nil || b.Get(p.Rows[4].ID) == nil {
		t.Fatal("get")
	}
	b.Reset()
	b.Append([]byte("raw only\n"))
	if p := b.Query(Query{Levels: []string{"raw"}}); p.Matches != 1 {
		t.Fatalf("raw %+v", p)
	}
}

// Phase 2 exit criterion: 100,000 entries filter in < 100 ms.
func BenchmarkQuery100k(b *testing.B) {
	buf := New(100_000)
	var sb strings.Builder
	levels := []string{"INFO", "DEBUG", "WARNING", "ERROR"}
	for i := range 100_000 {
		fmt.Fprintf(&sb, "[2026-12-17 10:%02d:%02d] local.%s: Order %d placed for customer %d {\"id\":%d}\n", i/60%60, i%60, levels[i%4], i, i%977, i)
		if i%4 == 3 {
			sb.WriteString("#0 /var/www/html/app/Http/Controllers/OrderController.php(23): store()\n#1 {main}\n")
		}
	}
	buf.Append([]byte(sb.String()))
	for _, q := range []Query{{Text: "customer 976"}, {Levels: []string{"error"}}, {Levels: []string{"error"}, Text: "ordercontroller", Offset: 20_000}} {
		b.Run(fmt.Sprintf("%v/%q", q.Levels, q.Text), func(b *testing.B) {
			for b.Loop() {
				buf.Query(q)
			}
		})
	}
}
