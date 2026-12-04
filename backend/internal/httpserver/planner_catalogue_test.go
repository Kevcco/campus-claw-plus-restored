package httpserver
import("encoding/json";"strings";"testing")
func TestPlannerCatalogueBoundsWithoutBreakingSchemas(t *testing.T){
 tools:=[]candidate{};for i:=0;i<256;i++{tools=append(tools,candidate{ID:strings.Repeat("x",80),Description:strings.Repeat("工具",500),Schema:json.RawMessage(`{"type":"object","properties":{"query":{"type":"string"}}}`)})}
 observations:=[]string{};for i:=0;i<6;i++{observations=append(observations,strings.Repeat("结果",600))}
 skills:=[]map[string]any{};for i:=0;i<16;i++{skills=append(skills,map[string]any{"id":i,"description":strings.Repeat("说明",400)})}
 chosen,metadata,omitted:=boundedPlannerCatalogue(tools,skills,observations)
 raw,err:=json.Marshal(map[string]any{"tools":chosen,"skills":metadata,"observations":observations,"remaining_tool_calls":1,"omitted_capabilities":omitted})
 if err!=nil||len([]rune(string(raw)))>12000||omitted+len(chosen)+len(metadata)!=len(tools)+len(skills){t.Fatal("unbounded or lost catalogue accounting")}
 for _,v:=range chosen{if !json.Valid(v.Schema){t.Fatal("schema truncated")}}
}
