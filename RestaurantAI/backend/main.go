package main

import (
	"context"
	"log"
	"net"
	"net/http"
	"net/url"
	"os"
	"time"

	"restaurant-ai/backend/internal/api"

	"github.com/jackc/pgx/v5/pgxpool"
)

// APIサーバー
type Server struct {
	db *pgxpool.Pool
}

// OpenAPIインターフェースの実装確認
var _ api.StrictServerInterface = (*Server)(nil)

func main() {
	// PostgreSQL接続情報
	dsn := url.URL{
		Scheme: "postgres",
		User: url.UserPassword(
			os.Getenv("POSTGRES_USER"),
			os.Getenv("POSTGRES_PASSWORD"),
		),
		Host: net.JoinHostPort(
			os.Getenv("POSTGRES_HOST"),
			"5432",
		),
		Path: "/" + os.Getenv("POSTGRES_DB"),
	}

	query := dsn.Query()
	query.Set("sslmode", "disable")
	dsn.RawQuery = query.Encode()

	ctx, cancel := context.WithTimeout(
		context.Background(),
		10*time.Second,
	)

	db, err := pgxpool.New(ctx, dsn.String())
	if err != nil {
		cancel()
		log.Fatal(err)
	}
	defer db.Close()

	if err := db.Ping(ctx); err != nil {
		cancel()
		log.Fatal(err)
	}
	cancel()

	log.Println("PostgreSQL connected")

	// APIサーバー生成
	server := &Server{
		db: db,
	}

	// OpenAPI Strict Server
	strictHandler := api.NewStrictHandler(
		server,
		nil,
	)

	// OpenAPI自動生成ルーティング
	handler := api.Handler(strictHandler)

	httpServer := &http.Server{
		Addr:              ":8080",
		Handler:           handler,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      15 * time.Second,
		IdleTimeout:       60 * time.Second,
	}

	log.Println("RestaurantAI OpenAPI Backend started on :8080")

	log.Fatal(httpServer.ListenAndServe())
}

// GET /api/health
func (s *Server) GetHealth(
	ctx context.Context,
	request api.GetHealthRequestObject,
) (api.GetHealthResponseObject, error) {

	ctx, cancel := context.WithTimeout(
		ctx,
		3*time.Second,
	)
	defer cancel()

	if err := s.db.Ping(ctx); err != nil {
		return api.GetHealth503JSONResponse{
			Status:   "error",
			Backend:  "connected",
			Database: "disconnected",
		}, nil
	}

	return api.GetHealth200JSONResponse{
		Status:   "ok",
		Backend:  "connected",
		Database: "connected",
	}, nil
}
