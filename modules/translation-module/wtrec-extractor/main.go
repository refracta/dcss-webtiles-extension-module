// go:build 1.22
// main.go  – DSL-driven extractor + hooks (TRANAPP)
package main

import (
	"bufio"
	"encoding/json"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"unicode"
)

/* ─────────── A. 경로 설정 ─────────── */

const (
	localRoot = "../wtrec-downloader/wtrecs" // 입력 폴더
	tmpDir    = "units_tmp"                  // 중간 tmp
	outDir    = "output"                     // 결과 폴더
)

/* ─────────── B. 공통 유틸 ─────────── */

var invalid = regexp.MustCompile(`[%<>:"/\\|?*\x00-\x1f]`)

func safeName(s string) string {
	return invalid.ReplaceAllStringFunc(s, func(ch string) string { return fmt.Sprintf("%%%02X", ch[0]) })
}

// HTML 태그 제거용 간단 토크나이저
var tagRE = regexp.MustCompile(`</?[a-z]+>`)

func tokenize(src string) []string {
	out := tagRE.ReplaceAllString(src, "\x00")
	parts := strings.Split(out, "\x00")
	res := make([]string, 0, len(parts))
	for _, p := range parts {
		if p = strings.TrimSpace(p); p != "" {
			res = append(res, p)
		}
	}
	return res
}

/* ─────────── C. DSL & 훅 구현 ─────────── */

type pathSeg struct {
	key        string
	isArray    bool
	isObjArray bool
}

type processor struct {
	key     string
	msgType string
	path    []pathSeg
	option  string
	extract func(map[string]any) []string
	match   func(map[string]any) bool
}

/* ---- 1) 훅 정의 ---- */

type hookFn func(string) []string

var (
	hookTokenize hookFn = func(s string) []string { return tokenize(s) }

	hookQuoteRE        = regexp.MustCompile(`(?s)_{10,}\n\n<.+?>(.+?)\n<.+?>`)
	hookQuote   hookFn = func(s string) []string {
		if m := hookQuoteRE.FindStringSubmatch(s); len(m) == 2 {
			return []string{m[1]}
		}
		return nil
	}

	hookLines hookFn = func(s string) []string { return strings.Split(s, "\n") }

	hooks = map[string]hookFn{
		"tokenize": hookTokenize,
		"quote":    hookQuote,
		"lines":    hookLines,
	}
)

// Match DWEM's displayed columns, not the bytes in a colour-marked WebTiles row.
var colourOrEscape = regexp.MustCompile(`<<|</?[\w-]*>`)
var turnFrame = regexp.MustCompile(`^(<lightgrey>[ _]<lightgrey>)(.*)<lightgrey>$`)
var colour = regexp.MustCompile(`</?\w+>`)

func visible(s string) string {
	return colourOrEscape.ReplaceAllStringFunc(s, func(tag string) string {
		if tag == "<<" {
			return "<"
		}
		return ""
	})
}

func columns(s string) int {
	n := 0
	for _, ch := range s {
		switch {
		case unicode.Is(unicode.M, ch) || unicode.Is(unicode.Cf, ch) || unicode.IsControl(ch):
		case unicode.In(ch, unicode.Han, unicode.Hangul, unicode.Hiragana, unicode.Katakana) ||
			ch >= 0x3000 && ch <= 0x303f || ch >= 0xff01 && ch <= 0xff60 ||
			ch >= 0x1f300 && ch <= 0x1faff:
			n += 2
		default:
			n++
		}
	}
	return n
}

func mergedUnits(units []string, history bool, menu []any) []string {
	type row struct {
		text           string
		width, first   int
		frame, turnEnd bool
	}
	rows := make([]row, len(units))
	for i, s := range units {
		r := row{text: s, width: columns(visible(s))}
		if history {
			if m := turnFrame.FindStringSubmatch(s); m != nil {
				r.text, r.frame, r.turnEnd = m[2], true, strings.Contains(m[1], "_")
			}
		}
		if words := strings.Fields(visible(r.text)); len(words) > 0 {
			r.first = columns(words[0])
		}
		rows[i] = r
	}
	var out []string
	for i, r := range rows {
		if r.first == 0 {
			continue
		}
		text := r.text
		for j := i + 1; j < len(rows); j++ {
			prev, next := rows[j-1], rows[j]
			if j < len(menu) {
				item, _ := menu[j].(map[string]any)
				keys, _ := item["hotkeys"].([]any)
				level, hasLevel := item["level"].(float64)
				if len(keys) > 0 || hasLevel && level < 2 {
					break
				}
			}
			if prev.turnEnd || next.first == 0 || prev.width+1+next.first < 80 {
				break
			}
			part := strings.TrimLeftFunc(next.text, unicode.IsSpace)
			if next.frame {
				tags := colour.FindAllString(text, -1)
				if len(tags) > 0 && !strings.HasPrefix(tags[len(tags)-1], "</") {
					part = strings.TrimPrefix(part, tags[len(tags)-1])
				}
			}
			text = strings.TrimRightFunc(text, unicode.IsSpace) + " " + part
			out = append(out, text)
		}
	}
	return out
}

/* ---- 2) DSL 파서 ---- */

type attrFilter struct {
	keys  []string
	value any
}

var messageRE = regexp.MustCompile(`^[\w-]+`)
var attrRE = regexp.MustCompile(`^\[([\w-]+(?:\.[\w-]+)*)\s*=\s*("(?:[^"\\]|\\.)*"|true|false|null|-?\d+(?:\.\d+)?)\]`)
var targetRE = regexp.MustCompile(`^[\w-]+(?:\[o?\])?(?:\.[\w-]+(?:\[o?\])?)*(?:#(?:lines|quote|tokenize))?(?:\|merge)?$`)

func parseSpec(spec string) (msgType string, filters []attrFilter, path []pathSeg, option, operator string, err error) {
	msgType = messageRE.FindString(spec)
	rest := spec[len(msgType):]
	for strings.HasPrefix(rest, "[") {
		attr := attrRE.FindStringSubmatch(rest)
		if attr == nil {
			return "", nil, nil, "", "", fmt.Errorf("invalid attribute in %q", spec)
		}
		var value any
		if err := json.Unmarshal([]byte(attr[2]), &value); err != nil {
			return "", nil, nil, "", "", err
		}
		filters = append(filters, attrFilter{strings.Split(attr[1], "."), value})
		rest = rest[len(attr[0]):]
	}
	target, ok := strings.CutPrefix(rest, "@")
	if msgType == "" || !ok || !targetRE.MatchString(target) {
		return "", nil, nil, "", "", fmt.Errorf("invalid selector %q", spec)
	}
	tail, operator, _ := strings.Cut(target, "|")
	pathPart := tail
	if i := strings.Index(tail, "#"); i != -1 {
		pathPart, option = tail[:i], tail[i+1:]
	}

	for _, seg := range strings.Split(pathPart, ".") {
		ps := pathSeg{key: seg}
		switch {
		case strings.HasSuffix(seg, "[]"):
			ps.key, ps.isArray = seg[:len(seg)-2], true
		case strings.HasSuffix(seg, "[o]"):
			ps.key, ps.isArray, ps.isObjArray = seg[:len(seg)-3], true, true
		}
		path = append(path, ps)
	}
	return
}

/* ---- 3) 값 수집 ---- */

func collectValues(node any, path []pathSeg) []any {
	if node == nil {
		return []any{nil}
	}
	if len(path) == 0 {
		return []any{node}
	}
	seg, rest := path[0], path[1:]

	m, ok := node.(map[string]any)
	if !ok {
		return nil
	}
	child, ok := m[seg.key]
	if !ok {
		return []any{nil}
	}

	var nextNodes []any
	switch {
	case seg.isArray && seg.isObjArray:
		if objArr, ok := child.(map[string]any); ok {
			for _, v := range objArr {
				nextNodes = append(nextNodes, v)
			}
		}
	case seg.isArray:
		if arr, ok := child.([]any); ok {
			nextNodes = append(nextNodes, arr...)
		}
	default:
		nextNodes = []any{child}
	}

	var out []any
	for _, n := range nextNodes {
		out = append(out, collectValues(n, rest)...)
	}
	return out
}

/* ---- 4) Processor 팩토리 ---- */

func makeProcessor(spec string) (processor, error) {
	msgType, filters, path, option, operator, err := parseSpec(spec)
	if err != nil {
		return processor{}, err
	}
	hook := hooks[option]

	return processor{
		key:     spec,
		msgType: msgType,
		path:    path,
		option:  option,
		match: func(m map[string]any) bool {
			if m["msg"] != msgType {
				return false
			}
			for _, filter := range filters {
				var node any = m
				for _, key := range filter.keys {
					obj, _ := node.(map[string]any)
					var ok bool
					node, ok = obj[key]
					if !ok {
						return false
					}
				}
				if node != filter.value {
					return false
				}
			}
			return true
		},
		extract: func(m map[string]any) []string {
			vals := collectValues(m, path)
			var out []string
			for _, v := range vals {
				if s, ok := v.(string); ok && s != "" {
					if hook != nil {
						out = append(out, hook(s)...)
					} else {
						out = append(out, s)
					}
				} else if operator != "" {
					out = append(out, "")
				}
			}
			if operator == "merge" {
				var menu []any
				if (msgType == "menu" || msgType == "update_menu_items") && strings.HasSuffix(spec, "@items[].text|merge") {
					menu, _ = m["items"].([]any)
				}
				return mergedUnits(out, m["type"] == "formatted-scroller" && m["tag"] == "" && m["start_at_end"] == true, menu)
			}
			return out
		},
	}, nil
}

/* ---- 5) 전체 스펙 → processors ---- */

func processors(extra []string) ([]processor, error) {
	specs := []string{
		"ui-push@text#lines|merge", "menu@items[].text|merge", "update_menu_items@items[].text|merge",
		"ui-push@body#lines|merge", "ui-push@desc#lines|merge", "ui-push@status#lines|merge", "ui-push@prompt#lines|merge",
		"game_ended@message",
		"map@cells[].mon.name",
		"map@cells[].mon.plural",
		"menu@alt_more",
		"menu@items[].text",
		"menu@more",
		"menu@title.text",
		"msgs@messages[].text",
		"msgs@messages[].text#tokenize",
		"player@god",
		"player@inv[o].inscription",
		"player@inv[o].name",
		"player@inv[o].qty_field",
		"player@inv[o].action_verb",
		"player@place",
		"player@quiver_desc",
		"player@species",
		"player@status[].desc",
		"player@status[].light",
		"player@status[].text",
		"player@title",
		"player@unarmed_attack",
		"txt@lines[o]",
		"ui-push@actions",
		"ui-push@description",
		"ui-push@favour",
		"ui-push@name",
		"ui-push@powers",
		"ui-push@powers_list",
		"ui-push@service_fee",
		"ui-push@wrath",
		"ui-push@desc",
		"ui-push@desc#quote",
		"ui-push@desc#lines",
		"ui-push@body",
		"ui-push@body#quote",
		"ui-push@body#lines",
		"ui-push@highlight",
		"ui-push@main-items.buttons[].description",
		"ui-push@main-items.buttons[].labels[]",
		"ui-push@main-items.labels[].label",
		"ui-push@more",
		"ui-push@prompt",
		"ui-push@quote",
		"ui-push@spellset[].label",
		"ui-push@spellset[].spells[].effect",
		"ui-push@spellset[].spells[].letter",
		"ui-push@spellset[].spells[].range_string",
		"ui-push@spellset[].spells[].schools",
		"ui-push@spellset[].spells[].title",
		"ui-push@sub-items.buttons[].description",
		"ui-push@sub-items.buttons[].label",
		"ui-push@text",
		"ui-push@text#lines",
		"ui-push@text#tokenize",
		"ui-push@feats[].title",
		"ui-push@feats[].body",
		"ui-push@title", `ui-push[type="describe-item"]@title`,
		"ui-state@highlight",
		"ui-state@text",
		"update_menu@alt_more",
		"update_menu@more",
		"update_menu@title.text",
		"update_menu_items@items[].text",
		"init_input@prompt",
		"version@text",
	}

	ps := make([]processor, 0, len(specs))
	seen := make(map[string]bool)
	for _, s := range append(specs, extra...) {
		if seen[s] {
			continue
		}
		proc, err := makeProcessor(s)
		if err != nil {
			return nil, err
		}
		ps = append(ps, proc)
		seen[s] = true
	}
	return ps, nil
}

/* ─────────── D. tmp writer ─────────── */

type fileWriter struct {
	file   *os.File
	writer *bufio.Writer
}
type writerPool struct {
	mu   sync.Mutex
	open map[string]*fileWriter
}

func newWriterPool() *writerPool { return &writerPool{open: make(map[string]*fileWriter)} }
func (p *writerPool) write(key, val string) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	fw, ok := p.open[key]
	if !ok {
		f, err := os.Create(filepath.Join(tmpDir, safeName(key)+".tmp"))
		if err != nil {
			return err
		}
		fw = &fileWriter{file: f, writer: bufio.NewWriter(f)}
		p.open[key] = fw
	}
	return json.NewEncoder(fw.writer).Encode(val)
}
func (p *writerPool) closeAll() {
	p.mu.Lock()
	defer p.mu.Unlock()
	for _, fw := range p.open {
		fw.writer.Flush()
		fw.file.Close()
	}
}

/* ─────────── E. JSON 파일 처리 ─────────── */

func processFile(path string, procs []processor, pool *writerPool) error {
	f, err := os.Open(path)
	if err != nil {
		return err
	}
	defer f.Close()

	var doc struct {
		Data []json.RawMessage `json:"data"`
	}
	if err := json.NewDecoder(f).Decode(&doc); err != nil {
		return err
	}
	for _, raw := range doc.Data {
		var m map[string]any
		if json.Unmarshal(raw, &m) != nil {
			continue
		}
		for _, p := range procs {
			if p.match(m) {
				for _, s := range p.extract(m) {
					if err := pool.write(p.key, s); err != nil {
						return err
					}
				}
			}
		}
	}
	return nil
}

/* ─────────── F. tmp → 중복 제거·정렬 → 저장 ─────────── */

func sortUniq(lines []string) []string {
	sort.Strings(lines)
	out := make([]string, 0, len(lines))
	var prev string
	for _, l := range lines {
		if l != prev {
			out = append(out, l)
			prev = l
		}
	}
	return out
}
func flushTmp(parallel int) error {
	_ = os.MkdirAll(outDir, 0o755)

	ents, _ := os.ReadDir(tmpDir)
	sem := make(chan struct{}, parallel)
	var wg sync.WaitGroup

	for _, ent := range ents {
		if ent.IsDir() || !strings.HasSuffix(ent.Name(), ".tmp") {
			continue
		}
		ent := ent
		wg.Add(1)
		sem <- struct{}{}
		go func() {
			defer wg.Done()
			tmpPath := filepath.Join(tmpDir, ent.Name())
			f, err := os.Open(tmpPath)
			if err != nil {
				fmt.Println("⚠", err)
				<-sem
				return
			}
			var lines []string
			sc := bufio.NewScanner(f)
			for sc.Scan() {
				lines = append(lines, strings.TrimSpace(sc.Text()))
			}
			f.Close()

			lines = sortUniq(lines)
			outPath := filepath.Join(outDir, strings.TrimSuffix(ent.Name(), ".tmp")+".json")
			of, _ := os.Create(outPath)
			w := bufio.NewWriter(of)
			w.WriteString("[\n")
			for i, l := range lines {
				if i > 0 {
					w.WriteString(",\n")
				}
				w.WriteString("  " + l)
			}
			w.WriteString("\n]\n")
			w.Flush()
			of.Close()
			fmt.Printf("✅  %s (%d)\n", outPath, len(lines))
			<-sem
		}()
	}
	wg.Wait()
	return nil
}

/* ─────────── G. main ─────────── */

func main() {
	_ = os.MkdirAll(tmpDir, 0o755)

	/* 1) 입력 파일 스캔 */
	var files []string
	filepath.WalkDir(localRoot, func(p string, d fs.DirEntry, err error) error {
		if err == nil && !d.IsDir() && strings.HasSuffix(d.Name(), ".json") {
			files = append(files, p)
		}
		return nil
	})
	total := len(files)
	if total == 0 {
		fmt.Println("⚠  no json under", localRoot)
		return
	}
	sort.Strings(files)
	fmt.Printf("📄 %d files found\n", total)

	/* 2) 병렬 파싱 */
	procs, err := processors(os.Args[1:])
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	pool := newWriterPool()

	maxParse := runtime.NumCPU() * 4
	sem := make(chan struct{}, maxParse)
	var wg sync.WaitGroup

	var done int32 // <= 처리된 파일 수

	logProgress := func() {
		d := atomic.AddInt32(&done, 1)     // 완료 개수
		if d%100 == 0 || int(d) == total { // 100개마다 또는 끝에서만
			fmt.Printf("   … %d / %d done  (%d remaining)\n",
				d, total, total-int(d))
		}
	}

	for _, f := range files {
		f := f
		wg.Add(1)
		sem <- struct{}{}
		go func() {
			if err := processFile(f, procs, pool); err != nil {
				fmt.Println("⚠", err)
			}
			logProgress() // ← 여기!
			wg.Done()
			<-sem
		}()
	}
	wg.Wait()
	pool.closeAll()

	/* 3) tmp → 결과 */
	if err := flushTmp(runtime.NumCPU() * 2); err != nil {
		fmt.Println("❌", err)
	}
	fmt.Println("🥳  done")
}
