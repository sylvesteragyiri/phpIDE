package ipc

import "testing"

func TestEmitReachesGoListenersBeforeStartup(t *testing.T) {
	r := NewRuntime()
	var got []any
	r.On("x", func(d any) { got = append(got, d) })
	r.On("x", func(d any) { got = append(got, d) })
	r.Emit("x", 1)
	r.Emit("y", 2)
	if len(got) != 2 || got[0] != 1 {
		t.Fatalf("got %v", got)
	}
}

func TestShutdownRunsHooksInReverseOnce(t *testing.T) {
	r := NewRuntime()
	var order []int
	r.OnShutdown(func() { order = append(order, 1) })
	r.OnShutdown(func() { order = append(order, 2) })
	r.Shutdown(nil)
	r.Shutdown(nil)
	if len(order) != 2 || order[0] != 2 || order[1] != 1 {
		t.Fatalf("order %v", order)
	}
}
