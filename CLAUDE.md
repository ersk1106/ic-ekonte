# 患者説明動画の絵コンテ作成ツール（社外秘）— 引き継ぎメモ

株式会社メディカスタッフプロモーション（ICナビ）の患者説明動画の絵コンテを、病院の同意書などから作るためのツール。
seo-tools（株式会社Con-fer）とは別の案件。混ぜない。

## 決まり
- 日本語で、平易に。専門用語には短い説明を。
- **社外秘**：過去の絵コンテ・病院の資料の原本は Google Drive「絵コンテ（社外秘）」（folder id 15_QyLHGUhikObQwZ2DLodwPZWfE14KZz）に置いたまま、コネクタで読む。リポジトリに原本を入れない（input/・output/ は .gitignore）。Artifact で公開しない（作るなら非公開のまま、ユーザーに確認）。
- 数字（合併症の頻度・時間）は同意書・病院の資料にあるものだけ。ないときは［要確認］。
- イラストは社内の専門の担当者が透過PNGで作る。こちらは「流用／新規（指示）／資料の画像」を書く。
- Drive のコネクタは10MBを超えるファイルを取り込めない（read_file_content で文字だけは読める）。

## Drive の構成
- 過去の絵コンテ/麻酔（1K9e2CflGOH8Dv2jqiWVxIy8yjw6KIjWl）：全身麻酔を受けられる方へ（4）.xlsx（11MB）・麻酔 合併症部分.xlsx・別病院の赤字入りPDF 3本
- 案件（1ol_299KfdtdmygwhdcgtgPQqiNMy7At2）：浦添総合病院の7フォルダ（各フォルダに同意書「麻酔説明・同意書」（スキャン3ページ）、参考に他病院の絵コンテPDF）

## 状況（2026-12-08）
- 書き方の決まり docs/style_guide.md（v0.2・麻酔）。病院の赤字は決まりに入れない（ユーザー指示）。PICTURE は文字で書く B形式。読む速さ約4.7字/秒はおおむね合っている（ユーザー回答）。
- 書き出し：`python3 tools/build_ekonte.py <絵コンテ.json> <出力.xlsx>`（修正欄は元の様式と同じセルのチェックボックス、作成者はメディカスタッフプロモーション）。
- 資料の受け渡しページ（非公開Artifact）https://claude.ai/artifact/BszpT33qpa4woqQMR8Syxa （slug 581a34ee-3e3f-4e4f-943d-c912f7dc074f）。Excel/Word/PowerPoint はブラウザ内で展開して画像・XMLを assets に、記録は db の uploads（case・name・memo・parts[path,id]）。読むときは db_list → read_asset で中身を集めて組み立て直す。
- 浦添総合病院（全身麻酔は作成済み＝A）：同意書なしで提案用の7本（全身+硬膜外・脊髄くも膜下・脊髄くも膜下+硬膜外・脊髄くも膜下+下肢ブロック・全身+上肢ブロック・全身+腹部ブロック・全身+下肢ブロック）を作成し、ユーザーに渡した（2026-12-08）。2026-12-09 に同意書が見つかり、同意書に合わせて作り直した版（画像つき）を渡した：合併症は同意書の分け方（全身／硬膜外・脊髄／神経ブロック／麻酔全般）、抗凝固薬・血圧低下・尿閉のカットは削除、神経ブロックは全身麻酔で眠った後。画像は、合併症＝合併症Excelの絵、全身麻酔の部分＝別版（全身麻酔②のPDF）の絵を仮に、新しいカット＝「全身麻酔と区域麻酔」の似た絵を仮に、同意書の説明カット＝同意書を赤枠で囲んだ画像。2026-12-09 に浦添版の全身麻酔Excel（53カット、CUT番号＝画像番号）が受け渡しページに届き、全身麻酔の部分（41カット）を浦添版の絵に差し替えた（同意書の説明カットも浦添版の絵を優先）。全身麻酔以外の動画では「全身麻酔」の文字の差し替えを確認事項に書く。受け渡しページの画像は read_asset で1枚ずつ取り込む（scratchpad の artifact-files に保存される）。中身の元（content/urasoe2.py・base_data.py・docimg.py）はリポジトリ外（社外秘）。
- tools/extract_pdf_pictures.py：印刷した絵コンテPDFからCUTごとの絵とナレーションを取り出す（仮の絵に使う）。
- 表記は「脊髄くも膜下麻酔」（ユーザー指示。Drive のフォルダ名は「脊椎」のまま）。

## 映像制作ダッシュボード（前任者からの引き継ぎ、2026-12-15）
- 前任者の資料は `handoff/`（HANDOFF.md・お試し版 demo/・絵コンテ作成ツール tool/・旧PHP php-old/・スキル skill/。画像・動画・テンプレExcelは入れていない）。
- **本番サーバー版（PHP）を作り直した**：`portal/`（README.md に設置手順）。お試し版の画面（病院単位・営業担当・作成ツール内蔵・ナビ子・参考資料・保留・修正版OK/NO・これまでの動画・見積もり判定・学習コーナー）を PHP＋MySQL で動かす。ナビ子は ai.php が Claude API（公式PHP SDK、モデル claude-opus-5-5、断られたとき別モデルが引き継ぐ server-side fallback 入り）に中継、APIキーは config.php だけ。暗証番号はハッシュで保存（作った直後だけ表示）。
- ZIP：`cd portal && sh make_zip.sh` → dist/icnavi-portal.zip（約7MB、vendor 込み）。tool.js・app.css・template.js は `build_assets.py` で handoff から作る。
- ローカルの通しテスト（php -S＋MariaDB＋疑似API）は済み。未実施：本物のAPIキーでの呼び出し、サーバーへの設置、HANDOFF.md の残り（2〜4）。
- 設置（2026-12-16）：install.php の画面で config.php を作る（inc/setup_wizard.php）、APIキーは「スタッフ・設定」から（保存フォルダの ai_key.php）、サーバー上で展開する unzip.php。手順書 portal/docs/setup_xserver.html。**試験設置先はエックスサーバーの初期ドメイン https://xs948140.xsrv.jp/icnavi/ 、サイト全体にベーシック認証（アクセス制限、試験中だけ。本番でOFF）**。Apache＋ベーシック認証の下で全体の流れを確認済み。ユーザーが設置作業中（こちらからはアップロードできない）。
