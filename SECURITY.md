# Security Policy

脆弱性は公開Issueへ詳細を書かず、利用可能な場合はGitHubの非公開脆弱性報告を使ってください。

- 検索と計測は同一オリジンのPOSTだけを受けます。
- JSONサイズ、文字数、院、日付、イベント名を制限します。
- 公式APIのオリジンをコードで固定し、返却URLも`kokkai.ndl.go.jp`だけを許可します。
- 全公式APIアクセスをDurable Objectで直列化し、3秒間隔を永続時刻で強制します。
- 本文をHTMLとして解釈せず、クライアントはDOMの`textContent`だけで表示します。
- CSP、frame制限、権限制限、MIME sniffing防止を付けます。
