package app

import (
	"context"
	"testing"

	"phpide/internal/ipc"
)

func TestBeforeCloseAsksOnlyWhenDirty(t *testing.T) {
	rt := ipc.NewRuntime()
	asked := 0
	rt.On(EventCloseRequested, func(any) { asked++ })
	a := New(rt)
	if a.beforeClose(context.Background()) || asked != 0 {
		t.Fatal("clean editors must close")
	}
	a.SetDirtyCount(2)
	if !a.beforeClose(context.Background()) || asked != 1 {
		t.Fatal("dirty editors must ask")
	}
	a.Quit() // no window in tests: only marks quitting
	if a.beforeClose(context.Background()) || asked != 1 {
		t.Fatal("after Quit the window closes")
	}
}
