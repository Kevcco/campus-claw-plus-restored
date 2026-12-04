package assignments

const AttachmentReviewAnswer = "已提交答案附件，请教师查看原件批阅。"

func ValidSubmitAnswer(in SubmitInput) bool {
	return Text(in.Answer, 20000) || (in.Answer == "" && len(in.FileIDs) > 0 && ValidFileIDs(in.FileIDs))
}

type File struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	MediaType string `json:"media_type"`
	Size      int    `json:"size_bytes"`
	SHA256    string `json:"sha256"`
	Text      string `json:"text"`
	Data      []byte `json:"data,omitempty"`
}

func ValidFileIDs(ids []string) bool {
	if len(ids) > 6 {
		return false
	}
	seen := map[string]bool{}
	for _, id := range ids {
		if len(id) != 32 || seen[id] {
			return false
		}
		for _, c := range id {
			if !(c >= '0' && c <= '9' || c >= 'a' && c <= 'f') {
				return false
			}
		}
		seen[id] = true
	}
	return true
}
