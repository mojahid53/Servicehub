// Command build-frontend builds the React frontend into dist/ without
// Node.js, replacing `vite build`:
//
//   - JavaScript/TypeScript/JSX is bundled with esbuild's Go library (the
//     same bundler Vite uses under the hood).
//   - Tailwind CSS v4 is compiled by running Tailwind's own compiler
//     (node_modules/tailwindcss/dist/lib.js) inside goja, a JavaScript engine
//     written in Go. Class names are collected from index.html and src/.
//
// It still needs the packages in node_modules (React, Firebase, Tailwind...),
// which are already installed; it does not need Node.js itself.
//
// Run from the project root:
//
//	go -C backend-go run ./cmd/build-frontend -root ..
package main

import (
	"errors"
	"flag"
	"fmt"
	"io/fs"
	"log"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"time"

	"github.com/dop251/goja"
	"github.com/evanw/esbuild/pkg/api"
)

// Browser targets of Tailwind CSS v4 / Vite's modern defaults.
var engines = []api.Engine{
	{Name: api.EngineChrome, Version: "111"},
	{Name: api.EngineEdge, Version: "111"},
	{Name: api.EngineFirefox, Version: "128"},
	{Name: api.EngineSafari, Version: "16.4"},
}

func main() {
	root := flag.String("root", ".", "project root (holds index.html, src/, node_modules/)")
	flag.Parse()
	if err := os.Chdir(*root); err != nil {
		log.Fatalf("Cannot open project root %q: %v", *root, err)
	}
	start := time.Now()
	if err := build(); err != nil {
		log.Fatalf("Frontend build failed: %v", err)
	}
	log.Printf("Frontend built into dist/ in %s", time.Since(start).Round(time.Millisecond))
}

func build() error {
	for _, need := range []string{"index.html", "src/main.tsx", "node_modules/tailwindcss/dist/lib.js", "node_modules/react"} {
		if _, err := os.Stat(need); err != nil {
			return fmt.Errorf("missing %s (run from the project root; node_modules must be present)", need)
		}
	}

	log.Print("Compiling Tailwind CSS...")
	css, err := compileTailwind("src/index.css")
	if err != nil {
		return fmt.Errorf("tailwind: %w", err)
	}

	log.Print("Bundling JavaScript with esbuild...")
	res := api.Build(api.BuildOptions{
		EntryPoints:       []string{"src/main.tsx"},
		Bundle:            true,
		Write:             false,
		Outdir:            "dist/assets",
		EntryNames:        "[name]-[hash]",
		AssetNames:        "[name]-[hash]",
		Format:            api.FormatESModule,
		Platform:          api.PlatformBrowser,
		Target:            api.ES2020,
		Engines:           engines,
		JSX:               api.JSXAutomatic,
		MinifyWhitespace:  true,
		MinifyIdentifiers: true,
		MinifySyntax:      true,
		LegalComments:     api.LegalCommentsNone,
		Tsconfig:          "tsconfig.json",
		Define: map[string]string{
			"process.env.NODE_ENV": `"production"`,
		},
		Loader: map[string]api.Loader{
			".png": api.LoaderFile, ".jpg": api.LoaderFile, ".jpeg": api.LoaderFile,
			".svg": api.LoaderFile, ".webp": api.LoaderFile, ".gif": api.LoaderFile,
			".woff": api.LoaderFile, ".woff2": api.LoaderFile,
		},
		Plugins:  []api.Plugin{tailwindPlugin(css)},
		LogLevel: api.LogLevelWarning,
	})
	if len(res.Errors) > 0 {
		msgs := api.FormatMessages(res.Errors, api.FormatMessagesOptions{Kind: api.ErrorMessage})
		return errors.New(strings.Join(msgs, "\n"))
	}

	// Fresh dist/ like Vite's emptyOutDir.
	if err := os.RemoveAll("dist"); err != nil {
		return err
	}
	distAbs, err := filepath.Abs("dist")
	if err != nil {
		return err
	}
	var jsURL, cssURL string
	for _, f := range res.OutputFiles {
		if err := os.MkdirAll(filepath.Dir(f.Path), 0o755); err != nil {
			return err
		}
		if err := os.WriteFile(f.Path, f.Contents, 0o644); err != nil {
			return err
		}
		rel, err := filepath.Rel(distAbs, f.Path)
		if err != nil {
			return err
		}
		url := "/" + filepath.ToSlash(rel)
		switch filepath.Ext(f.Path) {
		case ".js":
			jsURL = url
		case ".css":
			cssURL = url
		}
		log.Printf("  dist%s  %d kB", url, len(f.Contents)/1024)
	}
	if jsURL == "" {
		return errors.New("esbuild produced no JavaScript bundle")
	}

	html, err := os.ReadFile("index.html")
	if err != nil {
		return err
	}
	out := string(html)
	scriptTag := `<script type="module" src="/src/main.tsx"></script>`
	if !strings.Contains(out, scriptTag) {
		return errors.New("index.html: entry <script> tag not found")
	}
	out = strings.Replace(out, scriptTag, "", 1)
	head := fmt.Sprintf(`    <script type="module" crossorigin src="%s"></script>`+"\n", jsURL)
	if cssURL != "" {
		head += fmt.Sprintf(`    <link rel="stylesheet" crossorigin href="%s">`+"\n", cssURL)
	}
	out = strings.Replace(out, "  </head>", head+"  </head>", 1)
	if err := os.WriteFile("dist/index.html", []byte(out), 0o644); err != nil {
		return err
	}

	// Vite copies public/ into dist/, and the project's vite.config.ts copies
	// src/assets to dist/src/assets so "/src/assets/..." URLs keep working.
	if err := copyDir("public", "dist"); err != nil {
		return err
	}
	return copyDir("src/assets", "dist/src/assets")
}

// tailwindPlugin serves the compiled Tailwind CSS for src/index.css so
// esbuild minifies it and lowers modern syntax (nesting) for the targets.
func tailwindPlugin(css string) api.Plugin {
	return api.Plugin{
		Name: "tailwind",
		Setup: func(b api.PluginBuild) {
			b.OnResolve(api.OnResolveOptions{Filter: `index\.css$`}, func(args api.OnResolveArgs) (api.OnResolveResult, error) {
				return api.OnResolveResult{Path: filepath.Join(args.ResolveDir, args.Path), Namespace: "tailwind"}, nil
			})
			b.OnLoad(api.OnLoadOptions{Filter: ".*", Namespace: "tailwind"}, func(args api.OnLoadArgs) (api.OnLoadResult, error) {
				dir := filepath.Dir(args.Path)
				return api.OnLoadResult{Contents: &css, Loader: api.LoaderCSS, ResolveDir: dir}, nil
			})
		},
	}
}

// ---------------- Tailwind CSS via goja ----------------

func compileTailwind(entry string) (string, error) {
	input, err := os.ReadFile(entry)
	if err != nil {
		return "", err
	}
	libSrc, err := os.ReadFile("node_modules/tailwindcss/dist/lib.js")
	if err != nil {
		return "", err
	}
	// Lower newer syntax to what goja runs well.
	lowered := api.Transform(string(libSrc), api.TransformOptions{
		Loader: api.LoaderJS,
		Target: api.ES2017,
		Format: api.FormatCommonJS,
	})
	if len(lowered.Errors) > 0 {
		return "", errors.New(strings.Join(api.FormatMessages(lowered.Errors, api.FormatMessagesOptions{Kind: api.ErrorMessage}), "\n"))
	}

	candidates, err := scanCandidates()
	if err != nil {
		return "", err
	}
	log.Printf("  %d class-name candidates found in index.html and src/", len(candidates))

	vm := goja.New()
	vm.SetFieldNameMapper(goja.TagFieldNameMapper("json", true))
	console := vm.NewObject()
	logf := func(call goja.FunctionCall) goja.Value {
		parts := make([]string, len(call.Arguments))
		for i, a := range call.Arguments {
			parts[i] = a.String()
		}
		log.Printf("  [tailwind] %s", strings.Join(parts, " "))
		return goja.Undefined()
	}
	for _, m := range []string{"log", "warn", "error", "info", "debug"} {
		_ = console.Set(m, logf)
	}
	_ = vm.Set("console", console)
	_ = vm.Set("__readStylesheet", readStylesheet)

	wrapped := "var module = { exports: {} }; var exports = module.exports;\n" + string(lowered.Code) +
		"\n;globalThis.__tailwind = module.exports;"
	if _, err := vm.RunScript("tailwindcss/lib.js", wrapped); err != nil {
		return "", fmt.Errorf("loading Tailwind compiler: %w", err)
	}

	_, err = vm.RunString(`
globalThis.__compile = async function (css, candidates) {
  const compiler = await __tailwind.compile(css, {
    base: 'src',
    from: 'src/index.css',
    loadStylesheet: async (id, base) => __readStylesheet(id, base),
  });
  return compiler.build(candidates);
};`)
	if err != nil {
		return "", err
	}
	compileFn, _ := goja.AssertFunction(vm.Get("__compile"))
	result, err := compileFn(goja.Undefined(), vm.ToValue(string(input)), vm.ToValue(candidates))
	if err != nil {
		return "", err
	}
	promise, ok := result.Export().(*goja.Promise)
	if !ok {
		return "", errors.New("compile did not return a promise")
	}
	switch promise.State() {
	case goja.PromiseStateFulfilled:
		return promise.Result().String(), nil
	case goja.PromiseStateRejected:
		return "", fmt.Errorf("%v", promise.Result())
	default:
		return "", errors.New("compile did not finish")
	}
}

type stylesheet struct {
	Path    string `json:"path"`
	Base    string `json:"base"`
	Content string `json:"content"`
}

// readStylesheet resolves @import targets: "tailwindcss" (and its
// sub-files) from node_modules, anything else relative to the importer.
func readStylesheet(id, base string) (stylesheet, error) {
	var p string
	switch {
	case id == "tailwindcss":
		p = "node_modules/tailwindcss/index.css"
	case strings.HasPrefix(id, "tailwindcss/"):
		p = filepath.Join("node_modules", id)
		if filepath.Ext(p) == "" {
			p += ".css"
		}
	case strings.HasPrefix(id, "."):
		p = filepath.Join(base, id)
	default:
		p = filepath.Join("node_modules", id)
	}
	b, err := os.ReadFile(p)
	if err != nil {
		return stylesheet{}, fmt.Errorf("cannot load stylesheet %q: %w", id, err)
	}
	return stylesheet{Path: filepath.ToSlash(p), Base: filepath.ToSlash(filepath.Dir(p)), Content: string(b)}, nil
}

// scanCandidates collects possible class names the way Tailwind's scanner
// does: every token that could be a utility. Tokens that are not utilities
// are ignored by Tailwind, so over-collecting is harmless.
var tokenSplit = regexp.MustCompile("[\\s\"'`{}\\\\]+")

func scanCandidates() ([]string, error) {
	files := []string{"index.html"}
	err := filepath.WalkDir("src", func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		switch strings.ToLower(filepath.Ext(p)) {
		case ".ts", ".tsx", ".js", ".jsx", ".html":
			files = append(files, p)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	seen := map[string]bool{}
	add := func(tok string) {
		if tok != "" && len(tok) < 200 {
			seen[tok] = true
		}
	}
	for _, f := range files {
		b, err := os.ReadFile(f)
		if err != nil {
			return nil, err
		}
		for _, tok := range tokenSplit.Split(string(b), -1) {
			add(tok)
			add(strings.Trim(tok, ",;()?"))
			add(strings.TrimRight(tok, ",;)?:"))
		}
	}
	out := make([]string, 0, len(seen))
	for tok := range seen {
		out = append(out, tok)
	}
	sort.Strings(out)
	return out, nil
}

func copyDir(src, dst string) error {
	if _, err := os.Stat(src); errors.Is(err, os.ErrNotExist) {
		return nil
	}
	return filepath.WalkDir(src, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel, _ := filepath.Rel(src, p)
		target := filepath.Join(dst, rel)
		if d.IsDir() {
			return os.MkdirAll(target, 0o755)
		}
		b, err := os.ReadFile(p)
		if err != nil {
			return err
		}
		return os.WriteFile(target, b, 0o644)
	})
}
