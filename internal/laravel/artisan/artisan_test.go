package artisan

import (
	"os"
	"slices"
	"testing"
)

func TestParseListLaravel13(t *testing.T) {
	data, err := os.ReadFile("testdata/list-laravel13.json")
	if err != nil {
		t.Fatal(err)
	}
	cmds, err := ParseList(data)
	if err != nil {
		t.Fatal(err)
	}
	if len(cmds) < 100 {
		t.Fatalf("only %d commands", len(cmds))
	}
	byName := map[string]Command{}
	for _, c := range cmds {
		byName[c.Name] = c
		if c.Name == "_complete" {
			t.Error("hidden _complete listed")
		}
		for _, o := range c.Options {
			if GlobalOptions[o.Name] {
				t.Errorf("%s: global option --%s in form", c.Name, o.Name)
			}
		}
	}
	about := byName["about"]
	if len(about.Arguments) != 0 || len(about.Options) != 2 || about.Options[0].Name != "only" || !about.Options[0].AcceptValue {
		t.Errorf("about: %+v", about)
	}
	model, ok := byName["make:model"]
	if !ok || model.Namespace != "make" || len(model.Arguments) == 0 || model.Arguments[0].Name != "name" || !model.Arguments[0].Required {
		t.Fatalf("make:model: %+v", model)
	}
	if !slices.ContainsFunc(model.Options, func(o Option) bool { return o.Name == "migration" && o.Shortcut == "-m" && !o.AcceptValue }) {
		t.Error("make:model --migration (-m) flag missing")
	}
	if byName["inspire"].Namespace != "" {
		t.Error("top-level command has a namespace")
	}
}

func TestParseListWithPHPWarningsAndBadInput(t *testing.T) {
	cmds, err := ParseList([]byte("PHP Deprecated: something\n{\"commands\":[{\"name\":\"a:b\",\"definition\":{\"arguments\":{\"x\":{\"name\":\"x\",\"is_required\":true},\"y\":{\"name\":\"y\"}},\"options\":[]}}]}"))
	if err != nil || len(cmds) != 1 || cmds[0].Arguments[0].Name != "x" || cmds[0].Arguments[1].Name != "y" {
		t.Fatalf("%+v %v", cmds, err)
	}
	if _, err := ParseList([]byte("Could not open input file: artisan")); err == nil {
		t.Error("garbage accepted")
	}
}

func TestConfirmReason(t *testing.T) {
	if ConfirmReason("migrate:fresh", "local") == "" || ConfirmReason("db:wipe", "") == "" {
		t.Error("destructive commands need confirmation")
	}
	if ConfirmReason("make:model", "local") != "" {
		t.Error("make:model needs no confirmation locally")
	}
	if ConfirmReason("make:model", "Production") == "" {
		t.Error("everything needs confirmation in production")
	}
}

func TestGeneratedFiles(t *testing.T) {
	out := "\x1b[39;1m\r\n  \x1b[37;44;1m INFO \x1b[39;49;22m Model [/var/www/html/app/Models/Flight.php] created successfully.\r\n\r\n" +
		"   INFO  Migration [/var/www/html/database/migrations/2026_12_17_000000_create_flights_table.php] created successfully.\r\n" +
		// wrapped by a narrow terminal
		"   INFO  Controller [C:\\proj\\app\\Http\\Controllers\\Admin\\VeryLong\r\n  NamedController.php] created successfully.\r\n" +
		"   INFO  Model [/var/www/html/app/Models/Flight.php] created successfully.\r\n" + // duplicate
		"   ERROR  [x] something else\r\n"
	got := GeneratedFiles([]byte(out))
	want := []string{
		"/var/www/html/app/Models/Flight.php",
		"/var/www/html/database/migrations/2026_12_17_000000_create_flights_table.php",
		`C:\proj\app\Http\Controllers\Admin\VeryLongNamedController.php`,
	}
	if !slices.Equal(got, want) {
		t.Fatalf("got  %q\nwant %q", got, want)
	}
}
