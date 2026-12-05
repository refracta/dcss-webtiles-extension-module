# AdvancedRCEditor

The editor includes completion and inline documentation for DWEM RC options, including
`map_predictor = true`. The value is the lowercase literal `true`; the option
defaults to false. While spectating, Map Predictor reads the watched player's
active RC rather than the viewer's RC.

## Get Parameters
### arce_rcfile
When you click the edit rc button, it will immediately overwrite the RC file.

### arce_prepend
Adds text at the top of the RC the first time you open the editor. For example,
`?arce_prepend=always_show_zot%20%3D%20true` adds `always_show_zot = true`
above your existing settings. Use `%0A` for a line break and `%2B` for a literal
plus sign. Review the change and click **Save** to apply it.

When used together, the editor places `arce_prepend` first, the RC contents
(from `arce_rcfile` if provided) next, and `arce_append` last.

### arce_append
When you click the edit rc button, it will add the text to the bottom of the RC file.

### arce_game_id
It will automatically set the game id to open.
