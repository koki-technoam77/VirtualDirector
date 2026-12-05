-- サイトから文章が取れなかったときに貼り付けてもらった事業の説明。調査をやり直すときも使う
ALTER TABLE projects ADD COLUMN description TEXT;
