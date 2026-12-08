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
- 案件（1ol_299KfdtdmygwhdcgtgPQqiNMy7At2）：浦添総合病院の7フォルダ（中身はまだ空）

## 状況（2026-12-08）
- 書き方の決まり docs/style_guide.md（v0.2・麻酔）。病院の赤字は決まりに入れない（ユーザー指示）。PICTURE は文字で書く B形式。読む速さ約4.7字/秒はおおむね合っている（ユーザー回答）。
- 書き出し：`python3 tools/build_ekonte.py <絵コンテ.json> <出力.xlsx>`（修正欄は元の様式と同じセルのチェックボックス、作成者はメディカスタッフプロモーション）。
- 資料の受け渡しページ（非公開Artifact）https://claude.ai/artifact/BszpT33qpa4woqQMR8Syxa （slug 581a34ee-3e3f-4e4f-943d-c912f7dc074f）。Excel/Word/PowerPoint はブラウザ内で展開して画像・XMLを assets に、記録は db の uploads（case・name・memo・parts[path,id]）。読むときは db_list → read_asset で中身を集めて組み立て直す。
- 浦添総合病院（全身麻酔は作成済み＝A）：同意書なしで提案用の7本（全身+硬膜外・脊髄くも膜下・脊髄くも膜下+硬膜外・脊髄くも膜下+下肢ブロック・全身+上肢ブロック・全身+腹部ブロック・全身+下肢ブロック）を作成し、ユーザーに渡した（2026-12-08）。中身の元（content/urasoe.py）はリポジトリ外。
- 表記は「脊髄くも膜下麻酔」（ユーザー指示。Drive のフォルダ名は「脊椎」のまま）。
