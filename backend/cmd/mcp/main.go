package main

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/zwh9616/campus-claw-plus/backend/internal/classroommcp"
)

func main() {
	os.Exit(run())
}

func run() int {
	args := os.Args[1:]
	if len(args) == 1 && args[0] == "--healthcheck" {
		client := &http.Client{Timeout: 2 * time.Second}
		response, err := client.Get("http://127.0.0.1:8090/health")
		if err != nil {
			return 1
		}
		defer response.Body.Close()
		if response.StatusCode == 200 {
			return 0
		}
		return 1
	}
	address := "127.0.0.1:8090"
	if len(args) == 1 && args[0] == "--container" {
		address = "0.0.0.0:8090"
	} else if len(args) != 0 {
		return 2
	}
	handler, err := classroommcp.NewServer(os.Getenv("MCP_TOKEN"))
	if err != nil {
		fmt.Fprintln(os.Stderr, "classroom tool configuration invalid")
		return 2
	}
	server := &http.Server{Addr: address, Handler: handler, ReadHeaderTimeout: 2 * time.Second,
		ReadTimeout: 3 * time.Second, WriteTimeout: 3 * time.Second, IdleTimeout: 5 * time.Second, MaxHeaderBytes: 8192}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	done := make(chan error, 1)
	go func() { done <- server.ListenAndServe() }()
	select {
	case err := <-done:
		if errors.Is(err, http.ErrServerClosed) {
			return 0
		}
		fmt.Fprintln(os.Stderr, "classroom tool listener unavailable")
		return 1
	case <-ctx.Done():
		drain, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		if server.Shutdown(drain) != nil {
			_ = server.Close()
			return 1
		}
		return 0
	}
}
