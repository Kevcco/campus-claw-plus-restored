# 混合页开发验收文件

自写两段英文文字及原开发图片dev-03组合，使用固定ReportLab4.4.9生成；generator与每个PDF摘要在manifest。不是盲测、不参与CER分母。扫描页字节来源是已冻结ocr-v1/development-positive/dev-03.png，许可与来源沿用其清单。

mixed三页依次文字层/扫描/文字层；text-only证明不调用OCR；partial-blank证明后页失败不返回前页内容；encrypted、oversized、too-many、corrupt分别检查密码/20MP/100页/损坏边界。夹具密码仅用于自生成开发文件，不是服务凭据。生成器接受原dev-03路径，校验摘要后才写出。
