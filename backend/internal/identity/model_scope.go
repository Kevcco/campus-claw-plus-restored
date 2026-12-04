package identity

import "context"

// ModelScope is supplied only by authenticated handlers or persisted job
// dispatches. It is never decoded from public JSON.
type ModelScope struct {
	Principal Principal
	Owner     string
	Class     string
	Versions  map[string]int
}
type modelScopeKey struct{}

func WithModelPrincipal(ctx context.Context, p Principal) context.Context {
	return context.WithValue(ctx, modelScopeKey{}, ModelScope{Principal: p})
}
func WithModelJob(ctx context.Context, owner, class string, versions map[string]int) context.Context {
	return context.WithValue(ctx, modelScopeKey{}, ModelScope{Owner: owner, Class: class, Versions: versions})
}
func ModelScopeFrom(ctx context.Context) (ModelScope, bool) {
	v, ok := ctx.Value(modelScopeKey{}).(ModelScope)
	return v, ok
}
