package httpserver_test

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"github.com/zwh9616/campus-claw-plus/backend/internal/classroommcp"
	"github.com/zwh9616/campus-claw-plus/backend/internal/httpserver"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/mysqlstore"
)

type recordedTutor struct{ inputs []assistant.Input }

func (m *recordedTutor) Open(_ context.Context, input assistant.Input) (assistant.Stream, error) {
	m.inputs = append(m.inputs, input)
	return &assistantTestStream{owner: &assistantModelFixture{}}, nil
}

type recordingArithmetic struct{ calls int }

func (m *recordingArithmetic) CheckStep(_ context.Context, expr string) (classroommcp.ToolResult, error) {
	if expr != "1/2 = 2/4" {
		return classroommcp.ToolResult{}, identity.ErrInvalid
	}
	m.calls++
	return classroommcp.ToolResult{Content: []classroommcp.Content{{Type: "text", Text: "有理数相等"}}}, nil
}

func testPersonalWorkspace(t *testing.T, repo assistant.Store, auth assistantAuthFixture) {
	ctx := context.Background()
	for _, q := range []string{
		"INSERT INTO class_memberships(user_id,class_id) VALUES (3,1)",
		"INSERT INTO sessions(id,user_id,class_id,version,security_version,refresh_hash,refresh_expires) VALUES(REPEAT('4',32),3,1,1,1,UNHEX(REPEAT('04',32)),UTC_TIMESTAMP(3)+INTERVAL 1 HOUR)",
	} {
		if _, err := repo.DB.ExecContext(ctx, q); err != nil {
			t.Fatal(err)
		}
	}
	auth["class-teacher"] = identity.Principal{UserID: "3", Role: "teacher", ClassID: "1", SessionID: strings.Repeat("4", 32), SessionVersion: 1}
	m := &recordedTutor{}
	tool := &recordingArithmetic{}
	workspace := &httpserver.Workspace{Store: repo, Tool: tool, ToolClass: "1"}
	h := httpserver.AssistantHandler(slog.New(slog.NewTextHandler(io.Discard, nil)), auth, repo, assistantSources{&mysqlstore.Store{DB: repo.DB}}, m, "https://campus.test", http.NotFoundHandler(), workspace)
	server := httptest.NewTLSServer(h)
	defer server.Close()
	call := func(actor, method, path string, data any, want int) string {
		t.Helper()
		var body string
		if data != nil {
			b, e := json.Marshal(data)
			if e != nil {
				t.Fatal(e)
			}
			body = string(b)
		}
		r, e := http.NewRequest(method, server.URL+path, strings.NewReader(body))
		if e != nil {
			t.Fatal(e)
		}
		r.Header.Set("Authorization", "Bearer "+actor)
		r.Header.Set("Content-Type", "application/json")
		res, e := server.Client().Do(r)
		if e != nil {
			t.Fatal(e)
		}
		defer res.Body.Close()
		raw, e := io.ReadAll(res.Body)
		if e != nil || res.StatusCode != want {
			t.Fatalf("%s %s status %d expected %d: %s", method, path, res.StatusCode, want, string(raw))
		}
		return string(raw)
	}
	const base = "/api/v1/learning-workspace/"
	const conv = "/api/v1/conversations"
	t.Run("private notes persist and remain scoped to the uploader", func(t *testing.T) {
		const path = base + "personal-materials"
		const text = "课堂笔记：加法满足交换律。"
		file := map[string]string{"name": "我的笔记.md", "data": base64.StdEncoding.EncodeToString([]byte(text))}
		created := call("peer", "POST", path, file, 200)
		var saved assistant.PersonalMaterial
		if json.Unmarshal([]byte(created), &saved) != nil || saved.ID == "" || saved.Name != file["name"] || saved.Text != "" {
			t.Fatal("unexpected upload response", created)
		}
		if retry := call("peer", "POST", path, file, 200); retry != created {
			t.Fatal("retry created another private note")
		}
		page := call("peer", "GET", path, nil, 200)
		if !strings.Contains(page, saved.Name) || strings.Contains(page, text) {
			t.Fatal("expected private note metadata only")
		}
		if detail := call("peer", "GET", path+"/"+saved.ID, nil, 200); !strings.Contains(detail, text) {
			t.Fatal("uploader could not read private file contents")
		}
		for _, actor := range []string{"owner", "class-teacher", "outsider"} {
			if strings.Contains(call(actor, "GET", path, nil, 200), saved.Name) {
				t.Fatal("private name leaked in list", actor)
			}
			var absent, denied struct {
				Error json.RawMessage `json:"error"`
			}
			missing := call(actor, "GET", path+"/9223372036854775807", nil, 404)
			private := call(actor, "GET", path+"/"+saved.ID, nil, 404)
			if json.Unmarshal([]byte(missing), &absent) != nil || json.Unmarshal([]byte(private), &denied) != nil ||
				len(absent.Error) == 0 || string(absent.Error) != string(denied.Error) {
				t.Fatal("private file existence leaked", actor)
			}
		}
		var teacherNote assistant.PersonalMaterial
		receipt := call("class-teacher", "POST", path, file, 200)
		if json.Unmarshal([]byte(receipt), &teacherNote) != nil || teacherNote.ID == "" || teacherNote.ID == saved.ID {
			t.Fatal("identical uploads by different owners must remain separate")
		}
		call("peer", "GET", path+"/"+teacherNote.ID, nil, 404)
		if older := call("peer", "GET", path+"?before="+saved.ID, nil, 200); strings.Contains(older, saved.Name) {
			t.Fatal("cursor returned records outside its range")
		}
		call("peer", "POST", path, map[string]string{"name": "bad.md", "data": "/w=="}, 400)
		call("peer", "POST", path, map[string]string{"name": "bad.pdf", "data": file["data"]}, 400)
		call("peer", "POST", path, map[string]string{"name": "blank.txt", "data": "IA=="}, 400)
		call("peer", "POST", path, map[string]string{"name": "bad.md", "data": file["data"], "class_id": "2"}, 400)
	})
	create := func() string {
		var v struct {
			ID string `json:"conversation_id"`
		}
		if e := json.Unmarshal([]byte(call("peer", "POST", conv, nil, 201)), &v); e != nil || v.ID == "" {
			t.Fatal("create")
		}
		return v.ID
	}
	id := create()
	if err := repo.SaveTitle(ctx, auth["class-teacher"], id, "越权标题"); err != nil {
		t.Fatal(err)
	}
	if err := repo.SaveTitle(ctx, auth["peer"], id, "分数换算方法"); err != nil {
		t.Fatal(err)
	}
	if err := repo.SaveTitle(ctx, auth["peer"], id, "后续问题"); err != nil {
		t.Fatal(err)
	}
	listed := call("peer", "GET", base+"history", nil, 200)
	if !strings.Contains(listed, "分数换算方法") || strings.Contains(listed, "越权标题") || strings.Contains(listed, "后续问题") {
		t.Fatal("conversation title ownership or stability")
	}
	for _, actor := range []string{"peer", "class-teacher"} {
		var v assistant.Profile
		if e := json.Unmarshal([]byte(call(actor, "GET", base+"profile", nil, 200)), &v); e != nil || !v.Valid() || v.Version != 0 {
			t.Fatal("defaults", e)
		}
		v.Grade = actor + "-grade"
		v.Skills = []assistant.PersonalItem{{Name: "练习", Value: "多举例", Enabled: true}}
		v.Tools = []assistant.PersonalItem{}
		call(actor, "PUT", base+"profile", v, 200)
		call(actor, "PUT", base+"profile", v, 409)
	}
	upload := map[string]string{"name": "私有笔记.txt", "data": "cHJpdmF0ZS1ub3Rl"}
	call("peer", "POST", base+id+"/files", upload, 200)
	call("peer", "POST", base+id+"/files", map[string]string{"name": "test.png", "data": "bm90LXBuZw=="}, 400)
	for _, actor := range []string{"class-teacher", "outsider", "owner"} {
		call(actor, "GET", base+id+"/history", nil, 404)
		call(actor, "POST", base+id+"/files", upload, 404)
	}
	msg := func(i int, q string) map[string]any {
		return map[string]any{"client_message_id": fmt.Sprintf("workspace-message-%03d", i), "content": q, "personal": true}
	}
	call("class-teacher", "POST", conv+"/"+id+"/messages", msg(0, "问题"), 404)
	for i := 0; i < 5; i++ {
		q := "继续讨论"
		if i == 0 {
			q = "记住我的年级：高二"
		}
		result := call("peer", "POST", conv+"/"+id+"/messages", msg(i, q), 200)
		if !strings.Contains(result, "event: done") {
			t.Fatal("incomplete stream")
		}
	}
	if len(m.inputs) != 5 || m.inputs[4].Purpose != "personal-tutor" {
		t.Fatal("model call count or purpose")
	}
	last := m.inputs[4].Sources[0]
	for _, want := range []string{"private-note", "高二", "多举例", "答案"} {
		if !strings.Contains(last, want) {
			t.Fatal("missing private context", want)
		}
	}
	if strings.Contains(last, "class-teacher-grade") {
		t.Fatal("leaked other profile")
	}
	if got := call("peer", "GET", base+id+"/history", nil, 200); !strings.Contains(got, "私有笔记.txt") || strings.Count(got, "completed") != 5 {
		t.Fatal("history not persisted")
	}
	if got := call("class-teacher", "GET", base+"history", nil, 200); strings.Contains(got, "记住我的年级") {
		t.Fatal("history list leak")
	}
	id2 := create()
	call("peer", "POST", conv+"/"+id2+"/messages", msg(7, "通用问题"), 200)
	if next := m.inputs[5].Sources[0]; !strings.Contains(next, "高二") || strings.Contains(next, "private-note") {
		t.Fatal("cross-conversation context mismatch")
	}
	if got := call("outsider", "GET", base+"profile", nil, 200); strings.Contains(got, "class-teacher-grade") {
		t.Fatal("class switch leaked teacher profile")
	}
	var v assistant.Profile
	if err := json.Unmarshal([]byte(call("peer", "GET", base+"profile", nil, 200)), &v); err != nil {
		t.Fatal(err)
	}
	v.Tools = []assistant.PersonalItem{{Name: "验算", Value: "check-arithmetic-step", Enabled: true}}
	if err := json.Unmarshal([]byte(call("peer", "PUT", base+"profile", v, 200)), &v); err != nil {
		t.Fatal(err)
	}
	call("peer", "POST", conv+"/"+id2+"/messages", msg(8, "验算 1/2 = 2/4"), 200)
	if tool.calls != 1 || !strings.Contains(m.inputs[6].Sources[0], "有理数相等") {
		t.Fatal("enabled personal tool not invoked")
	}
	v.Tools = []assistant.PersonalItem{}
	v.Skills = []assistant.PersonalItem{}
	v.Grade = ""
	call("peer", "PUT", base+"profile", v, 200)
	id3 := create()
	call("peer", "POST", conv+"/"+id3+"/messages", msg(9, "验算 1/2 = 2/4"), 200)
	if tool.calls != 1 || strings.Contains(m.inputs[7].Sources[0], "高二") || strings.Contains(m.inputs[7].Sources[0], "多举例") {
		t.Fatal("removed setting was still used")
	}
	if err := repo.Remember(ctx, auth["peer"], "比值", "对话", "我分不清比值"); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(call("peer", "GET", base+"notes", nil, 200), "比值") {
		t.Fatal("missing personal learning evidence")
	}
	for _, who := range []string{"class-teacher", "outsider"} {
		if strings.Contains(call(who, "GET", base+"notes", nil, 200), "比值") {
			t.Fatal("learning evidence crossed owner scope")
		}
	}
	call("peer", "POST", base+"notes/forget", map[string]string{"value": "比值"}, 200)
	if err := repo.Remember(ctx, auth["peer"], "比值", "对话", "另一条证据"); err != nil {
		t.Fatal(err)
	}
	if strings.Contains(call("peer", "GET", base+"notes", nil, 200), "比值") {
		t.Fatal("forgotten topic reappeared")
	}
	if err := json.Unmarshal([]byte(call("peer", "GET", base+"profile", nil, 200)), &v); err != nil {
		t.Fatal(err)
	}
	longSkill := strings.Repeat("循序讲解", 150)
	v.Skills = []assistant.PersonalItem{{Name: "已配备导入技能", Value: longSkill, Enabled: true}, {Name: "未配备", Value: "不应发送的独立技能内容", Enabled: false}}
	call("peer", "PUT", base+"profile", v, 200)
	call("peer", "POST", conv+"/"+id3+"/messages", msg(10, "根据配备的技能继续讲解"), 200)
	lastInput := m.inputs[len(m.inputs)-1].Sources[0]
	if !strings.Contains(lastInput, longSkill) || strings.Contains(lastInput, "不应发送的独立技能内容") {
		t.Fatal("equipped skill selection failed")
	}
	if strings.Contains(call("class-teacher", "GET", base+"profile", nil, 200), "已配备导入技能") {
		t.Fatal("imported skill crossed user scope")
	}

	t.Run("SP versioned skill trial is private durable and memory free", func(t *testing.T) {
		var v assistant.Profile
		json.Unmarshal([]byte(call("peer", "GET", base+"profile", nil, 200)), &v)
		original := v.Skills[0]
		id := original.Package.ID
		v.Skills[0].Value = "新版说明：先举例再总结"
		json.Unmarshal([]byte(call("peer", "PUT", base+"profile", v, 200)), &v)
		if v.Skills[0].Package.Version != 2 || v.Skills[0].Package.Equipped != 1 {
			t.Fatal("implicit upgrade")
		}
		selected, e := repo.EquippedSkills(ctx, auth["peer"], v, "讲解")
		if e != nil || len(selected) != 1 || selected[0].Value != original.Value {
			t.Fatal("pin not used", e)
		}
		if _, e = repo.SkillVersion(ctx, auth["class-teacher"], id, 1); e == nil {
			t.Fatal("teacher read student skill")
		}
		before := call("peer", "GET", base+"notes", nil, 200)
		history := call("peer", "GET", base+"history", nil, 200)
		count := len(m.inputs)
		in := assistant.SkillTrialInput{ID: "10000000-0000-4000-8000-000000000001", SkillID: id, Version: 2, Question: "试用讲解"}
		result := call("peer", "POST", base+"skills/trial", in, 200)
		if !strings.Contains(result, "completed") || !strings.Contains(m.inputs[count].Sources[0], "新版说明") {
			t.Fatal("trial did not use requested version")
		}
		if call("peer", "POST", base+"skills/trial", in, 200) != result || len(m.inputs) != count+1 {
			t.Fatal("replay sent model twice")
		}
		in.Question = "changed"
		call("peer", "POST", base+"skills/trial", in, 409)
		for _, actor := range []string{"owner", "class-teacher", "outsider"} {
			call(actor, "POST", base+"skills/trial", in, 404)
		}
		if before != call("peer", "GET", base+"notes", nil, 200) || history != call("peer", "GET", base+"history", nil, 200) {
			t.Fatal("trial polluted memory/history")
		}
		v.Skills[0].Package.Equipped = 2
		json.Unmarshal([]byte(call("peer", "PUT", base+"profile", v, 200)), &v)
		selected, e = repo.EquippedSkills(ctx, auth["peer"], v, "讲解")
		if e != nil || !strings.Contains(selected[0].Value, "新版说明") {
			t.Fatal("explicit upgrade not used")
		}
	})

}
