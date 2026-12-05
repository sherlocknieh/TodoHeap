---
title: 文档页标题
---
# 文档页标题

## 标题来源

Starlight 使用 Markdown frontmatter 的 `title` 生成页面标题和主内容区 H1。正文应直接从内容或二级标题开始，不要再写与 `title` 相同的一级标题，否则页面会出现两个同名 H1。

用户指南页面统一保留 frontmatter `title`，并省略正文重复的 H1。

## 验证

- 页面主内容区只显示一个 H1，标题文本与 frontmatter `title` 一致。
