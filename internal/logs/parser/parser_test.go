package parser

import (
	"os"
	"strings"
	"testing"
)

const exceptionRecord = `[2026-12-17 14:32:07] local.ERROR: SQLSTATE[42703]: Undefined column: 7 ERROR:  column "statuss" does not exist {"userId":5,"exception":"[object] (Illuminate\\Database\\QueryException(code: 42703): SQLSTATE[42703]: Undefined column at /var/www/html/vendor/laravel/framework/src/Illuminate/Database/Connection.php:838)
[stacktrace]
#0 /var/www/html/vendor/laravel/framework/src/Illuminate/Database/Connection.php(794): Illuminate\\Database\\Connection->runQueryCallback('select * from \"...', Array, Object(Closure))
#1 /var/www/html/app/Http/Controllers/OrderController.php(23): Illuminate\\Database\\Eloquent\\Builder->paginate(25)
#2 [internal function]: App\\Http\\Controllers\\OrderController->index(Object(Illuminate\\Http\\Request))
#3 {main}
"} `

func TestParseSingleLine(t *testing.T) {
	cases := []struct {
		line                      string
		time, channel, level, msg string
		context                   string
	}{
		{"[2026-12-17 14:32:07] local.INFO: User logged in {\"id\":5} []", "2026-12-17 14:32:07", "local", "info", "User logged in", "{\n  \"id\": 5\n}"},
		{"[2026-12-17 14:32:07] production.WARNING: Disk {almost} full [] []", "2026-12-17 14:32:07", "production", "warning", "Disk {almost} full", ""},
		{"[2026-12-17T14:32:07.123456+00:00] testing.DEBUG: plain", "2026-12-17T14:32:07.123456+00:00", "testing", "debug", "plain", ""},
		{"[2026-12-17 14:32:07] local.NOTICE: a {\"b\":{\"c\":[1,2]}}", "2026-12-17 14:32:07", "local", "notice", "a", "{\n  \"b\": {\n    \"c\": [\n      1,\n      2\n    ]\n  }\n}"},
	}
	for _, c := range cases {
		if !IsHeader(c.line) {
			t.Errorf("not a header: %s", c.line)
			continue
		}
		r := Parse(c.line)
		if r.Time != c.time || r.Channel != c.channel || r.Level != c.level || r.Message != c.msg || r.Context != c.context || r.Raw {
			t.Errorf("%s\n got %+v", c.line, r)
		}
	}
}

func TestParseException(t *testing.T) {
	r := Parse(exceptionRecord)
	if r.Level != "error" || !strings.HasPrefix(r.Message, "SQLSTATE[42703]") || strings.Contains(r.Message, "exception") {
		t.Fatalf("message %q", r.Message)
	}
	if !strings.HasPrefix(r.Details, `{"userId":5,"exception":`) || !strings.Contains(r.Details, "#3 {main}") {
		t.Fatalf("details %q", r.Details)
	}
	frames := Frames(r.Details)
	if len(frames) != 5 {
		t.Fatalf("frames %+v", frames)
	}
	if frames[0].Index != -1 || frames[0].Line != 838 || !strings.HasSuffix(frames[0].File, "Connection.php") {
		t.Errorf("thrown at %+v", frames[0])
	}
	if frames[2].File != "/var/www/html/app/Http/Controllers/OrderController.php" || frames[2].Line != 23 || frames[2].Index != 1 {
		t.Errorf("frame #1 %+v", frames[2])
	}
	if frames[3].File != "" || !strings.HasPrefix(frames[3].Call, "[internal function]") || frames[4].Call != "{main}" {
		t.Errorf("internal/main %+v %+v", frames[3], frames[4])
	}
}

func TestNotHeaders(t *testing.T) {
	for _, l := range []string{
		"#0 /var/www/html/app.php(1): x()",
		"[stacktrace]",
		"[object] (Exception(code: 0): x at /a.php:1)",
		"[2026-12-17 14:32:07] no level here",
		"",
	} {
		if IsHeader(l) {
			t.Errorf("header: %q", l)
		}
	}
	r := Parse("PHP Fatal error: out of memory\nmore")
	if !r.Raw || r.Message != "PHP Fatal error: out of memory" || r.Details != "more" {
		t.Errorf("raw %+v", r)
	}
}

func TestWindowsPathsAndCRLF(t *testing.T) {
	r := Parse("[2026-12-17 14:32:07] local.ERROR: boom {\"exception\":\"[object] (Exception(code: 0): boom at C:\\\\proj\\\\app\\\\A.php:12)\r\n[stacktrace]\r\n#0 C:\\proj\\routes\\web.php(5): App\\A->b()\r\n#1 {main}\r\n\"} \r\n")
	f := Frames(r.Details)
	if len(f) != 3 || f[1].File != `C:\proj\routes\web.php` || f[1].Line != 5 || r.Message != "boom" {
		t.Fatalf("%q %+v", r.Message, f)
	}
}

// testdata/windows-laravel13.log is real Laravel 13 output on Windows (paths
// shortened to C:/proj): Monolog writes paths and class names with "/".
func TestRealWindowsLog(t *testing.T) {
	data, err := os.ReadFile("testdata/windows-laravel13.log")
	if err != nil {
		t.Fatal(err)
	}
	var records []string
	for _, line := range strings.Split(strings.TrimRight(string(data), "\n"), "\n") {
		if IsHeader(line) || len(records) == 0 {
			records = append(records, line)
		} else {
			records[len(records)-1] += "\n" + line
		}
	}
	if len(records) != 2 {
		t.Fatalf("%d records", len(records))
	}
	info := Parse(records[0])
	if info.Level != "info" || info.Message != "hello" || info.Context != "{\n  \"user\": 5\n}" {
		t.Errorf("info %+v", info)
	}
	boom := Parse(records[1])
	frames := Frames(boom.Details)
	if boom.Message != "e2e boom" || len(frames) != 20 {
		t.Fatalf("%q, %d frames", boom.Message, len(frames))
	}
	last := frames[len(frames)-2]
	if last.File != "C:/proj/artisan" || last.Line != 16 || frames[len(frames)-1].Call != "{main}" {
		t.Errorf("frames end %+v", frames[len(frames)-2:])
	}
}
