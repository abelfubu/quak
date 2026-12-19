# @quak/editor

Shared Monaco and Vim editor host.

`MonacoEditor` owns lazy loading, theme synchronization, native selection behavior, Vim lifecycle, focus/cursor state, and editor cleanup. Applications provide language loading and Monaco configuration hooks.

SQL completion and statement detection remain in `@quak/db`. HTTP language support should be supplied by the HTTP application rather than added to this package.
