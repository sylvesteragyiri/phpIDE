package files

import (
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"testing"
)

func TestCreateRenameDelete(t *testing.T) {
	s, dir := setup(t, "", nil)
	if err := s.CreateFile("app/Models/User.php"); err != nil {
		t.Fatal(err)
	}
	if err := s.CreateFile("app/Models/User.php"); !errors.Is(err, ErrExists) {
		t.Fatalf("second create: %v", err)
	}
	if err := s.CreateFolder("app/Enums"); err != nil {
		t.Fatal(err)
	}
	if err := s.CreateFolder("app/Enums"); !errors.Is(err, ErrExists) {
		t.Fatalf("second folder create: %v", err)
	}
	if err := s.Rename("app/Models/User.php", "app/Models/Account.php"); err != nil {
		t.Fatal(err)
	}
	if err := s.CreateFile("app/Models/User.php"); err != nil {
		t.Fatal(err)
	}
	if err := s.Rename("app/Models/User.php", "app/Models/Account.php"); !errors.Is(err, ErrExists) {
		t.Fatalf("rename onto existing: %v", err)
	}
	// changing only the case must work on case-insensitive file systems
	if err := s.Rename("app/Models/Account.php", "app/Models/account.php"); err != nil {
		t.Fatalf("case-only rename: %v", err)
	}
	if err := s.Rename("app/Enums", "app/Support/Enums"); err != nil {
		t.Fatal(err)
	}
	if st, err := os.Stat(filepath.Join(dir, "app", "Support", "Enums")); err != nil || !st.IsDir() {
		t.Fatalf("moved folder: %v", err)
	}
	for _, rel := range []string{"", "/", "../outside"} {
		if err := s.CreateFile(rel); err == nil {
			t.Errorf("CreateFile(%q) should fail", rel)
		}
	}
}

func TestDelete(t *testing.T) {
	if runtime.GOOS == "windows" && os.Getenv("PHPIDE_TEST_TRASH") == "" {
		// Moving to the Recycle Bin works (checked manually) but leaves items in the
		// developer's bin; set PHPIDE_TEST_TRASH=1 to run it.
		t.Skip("set PHPIDE_TEST_TRASH=1 to test the Recycle Bin")
	}
	s, dir := setup(t, "a.php", []byte("x"))
	res, err := s.Delete("a.php")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(dir, "a.php")); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("still there: %v", err)
	}
	if runtime.GOOS == "windows" && !res.Trashed {
		t.Error("expected the Recycle Bin on Windows")
	}
}
