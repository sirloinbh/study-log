# 838. Use the page title format of the shared kit

- Why: From 1.10.0 on, the shared kit names the browser tab `<page> · <app>`. study-log writes `<page> - <app>` itself, so its title test fails with the kit 1.12.0.
- The tab title is now `<page> · Study Log`, the same text the kit writes.
- The test no longer counts the `<title>` elements, because the kit adds one of its own.
