/system script remove [find name="su-wifi-data"]
/system scheduler remove [find name="su-wifi-data"]
/system script add name=su-wifi-data policy=read,write,policy,test source={
:local s [/system script get su-wifi-pull source]
:local i [:find $s ":local k \""]
:local k [:pick $s ($i + 10) [:find $s "\"" ($i + 10)]]
:local b ("https://saloum-envoi.mbow72816.workers.dev/wf/state?k=" . $k . "&part=")
:global suWfN 1
:global suWfT ""
:local fl do={ :global suWfN; :global suWfT; :if (([:len $suWfT] > 3000) || ($1 = "end")) do={ :local u ($2 . $suWfN); :if ($1 = "end") do={ :set u ($u . "&end=1") }; :do { /tool fetch url=$u http-method=post http-header-field="Content-Type: text/plain" http-data=$suWfT output=none } on-error={}; :set suWfN ($suWfN + 1); :set suWfT "" } }
:local r [/system resource get]
:set suWfT ("X;" . ($r->"version") . ";" . ($r->"board-name") . ";" . ($r->"uptime") . ";" . ($r->"cpu-load") . ";" . ($r->"free-memory") . "\n")
:foreach x in=[/user-manager user print as-value proplist=name,comment,disabled] do={ :set suWfT ($suWfT . "U;" . ($x->"name") . ";" . ($x->"disabled") . ";" . ($x->"comment") . "\n"); $fl "go" $b }
:foreach x in=[/user-manager user-profile print as-value proplist=user,profile,state,end-time] do={ :set suWfT ($suWfT . "Q;" . ($x->"user") . ";" . ($x->"profile") . ";" . ($x->"state") . ";" . ($x->"end-time") . "\n"); $fl "go" $b }
:foreach x in=[/user-manager session print as-value proplist=user,started] do={ :set suWfT ($suWfT . "S;" . ($x->"user") . ";" . ($x->"started") . "\n"); $fl "go" $b }
:foreach x in=[/system script find where (name~"^ACC-" || source~"^#CLIENTARCH")] do={ :set suWfT ($suWfT . "C;" . [/system script get $x name] . ";" . [/system script get $x source] . "\n"); $fl "go" $b }
:foreach x in=[/ip hotspot ip-binding print as-value proplist=type,mac-address,address,comment] do={ :set suWfT ($suWfT . "B;" . ($x->"type") . ";" . ($x->"mac-address") . ";" . ($x->"address") . ";" . ($x->"comment") . "\n") }
$fl "end" $b
}
/system scheduler add name=su-wifi-data interval=10m on-event="/system script run su-wifi-data" policy=read,write,policy,test start-time=startup
