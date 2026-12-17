//go:build !windows

package files

// moveToTrash is not implemented outside Windows yet (docs/KNOWN-ISSUES.md KI-7);
// the caller deletes permanently.
func moveToTrash(string) (bool, error) { return false, nil }
