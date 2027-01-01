<#
.SYNOPSIS
  RetroBox 8-Bit installer, router auditor, and safe uninstaller for Keenetic (Windows 11).

.DESCRIPTION
  Pure-ASCII Windows PowerShell 5.1 / 7+ compatible script.
  - Checks Windows 11 tools (ssh, tar, dist/ or npm run build).
  - Audits Keenetic Entware, existing Nginx, occupied ports, Home Assistant / Alice rules, and USB disks.
  - Uses an isolated vhost file in /opt/etc/nginx/retrobox.d/ on a free port with nginx -t rollback.
  - Safely uninstalls only RetroBox without touching Home Assistant, Alice, or USB ROMs.

.EXAMPLE
  .\deploy\keenetic-deploy.ps1
  .\deploy\keenetic-deploy.ps1 -RouterIp 192.168.1.1 -SshPort 222 -Action install
  .\deploy\keenetic-deploy.ps1 -RouterIp 192.168.1.1 -SshPort 222 -Action uninstall
#>

[CmdletBinding()]
param(
  [string]$RouterIp = '192.168.1.1',
  [int]$SshPort = 222,
  [string]$SshUser = 'root',
  [ValidateSet('', 'install', 'audit', 'uninstall')]
  [string]$Action = 'install',
  [int]$WebPort = 0,
  [string]$UsbGamesPath = '',
  [switch]$SkipBuild,
  [switch]$Force
)

$ErrorActionPreference = 'Stop'
try {
  [Console]::InputEncoding  = [System.Text.UTF8Encoding]::new($false)
  [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
} catch {}
$OutputEncoding = [System.Text.UTF8Encoding]::new($false)

$StringsB64 = 'eyJlcnJOb1NzaCI6ICLQndC1INC90LDQudC00LXQvSDQstGB0YLRgNC+0LXQvdC90YvQuSBPcGVuU1NIIChzc2guZXhlKS4g0JLQutC70Y7Rh9C40YLQtSDCq9Ca0LvQuNC10L3RgiBPcGVuU1NIwrsg0LIg0J/QsNGA0LDQvNC10YLRgNCw0YUgV2luZG93cyAxMSAtPiDQlNC+0L/QvtC70L3QuNGC0LXQu9GM0L3Ri9C1INC60L7QvNC/0L7QvdC10L3RgtGLLiIsICJlcnJOb1RhciI6ICLQndC1INC90LDQudC00LXQvSDQstGB0YLRgNC+0LXQvdC90YvQuSDQsNGA0YXQuNCy0LDRgtC+0YAgdGFyLmV4ZSAo0LTQvtC70LbQtdC9INCx0YvRgtGMINCyIEM6XFxXaW5kb3dzXFxTeXN0ZW0zMlxcdGFyLmV4ZSkuIiwgImVyclNzaEV4aXQiOiAiU1NILdC60L7QvNCw0L3QtNCwINC30LDQstC10YDRiNC40LvQsNGB0Ywg0YEg0L7RiNC40LHQutC+0LkgKHswfSk6XG57MX0iLCAiYXVkaXRIZWFkZXIiOiAi0KDQtdC30YPQu9GM0YLQsNGC0Ysg0LDRg9C00LjRgtCwINGA0L7Rg9GC0LXRgNCwIEtlZW5ldGljIiwgImF1ZGl0QXJjaE1lbSI6ICLQkNGA0YXQuNGC0LXQutGC0YPRgNCwIENQVTogezB9IHwg0J/QsNC80Y/RgtGMICjQktGB0LXQs9C+L9CX0LDQvdGP0YLQvi/QodCy0L7QsdC+0LTQvdC+INCc0JEpOiB7MX0iLCAib3BrZ09rIjogIkVudHdhcmUgKG9wa2cpOiDRg9GB0YLQsNC90L7QstC70LXQvSDQsiAvb3B0IiwgIm9wa2dFcnIiOiAiRW50d2FyZSAob3BrZykg0J3QlSDQvdCw0LnQtNC10L0g0LIgL29wdCEiLCAibmdpbnhJbnN0YWxsZWRXYXJuIjogIk5naW54INGD0LbQtSDRg9GB0YLQsNC90L7QstC70LXQvSDQvdCwINGA0L7Rg9GC0LXRgNC1ICh7MH0pIOKAlCDRgdGD0YnQtdGB0YLQstGD0Y7RidCw0Y8g0LrQvtC90YTQuNCz0YPRgNCw0YbQuNGPINCd0JUg0LHRg9C00LXRgiDQv9C10YDQtdC30LDQv9C40YHQsNC90LAuIiwgIm5naW54UnVubmluZyI6ICLQt9Cw0L/Rg9GJ0LXQvSIsICJuZ2lueFN0b3BwZWQiOiAi0L7RgdGC0LDQvdC+0LLQu9C10L0iLCAibmdpbnhOb3RJbnN0YWxsZWQiOiAiTmdpbngg0L/QvtC60LAg0L3QtSDRg9GB0YLQsNC90L7QstC70LXQvSAo0LHRg9C00LXRgiDRg9GB0YLQsNC90L7QstC70LXQvSDRh9C10YDQtdC3IG9wa2cgaW5zdGFsbCBuZ2lueCkuIiwgIm5naW54Q29uZnNGb3VuZCI6ICLQndCw0LnQtNC10L3RiyDQutC+0L3RhNC40LPQuCBOZ2lueDogezB9IiwgIm5naW54U2VydmljZXNXYXJuIjogItCe0LHQvdCw0YDRg9C20LXQvdGLINCw0LrRgtC40LLQvdGL0LUg0L/RgNCw0LLQuNC70LAv0YHQtdGA0LLQuNGB0Ysg0LIgTmdpbnggKNCyINGCLtGHLiDQstC+0LfQvNC+0LbQvdGL0LUgSG9tZSBBc3Npc3RhbnQgLyDQkNC70LjRgdCwKToiLCAiaW5pdFNlcnZpY2VzIjogItCh0LvRg9C20LHRiyBFbnR3YXJlOiB7MH0iLCAicG9ydHNPY2N1cGllZCI6ICLQl9Cw0L3Rj9GC0YvQtSDQv9C+0YDRgtGLINC90LAg0YDQvtGD0YLQtdGA0LU6IHswfSIsICJwb3J0U3VnZ2VzdGVkIjogItCg0LXQutC+0LzQtdC90LTRg9C10LzRi9C5INGB0LLQvtCx0L7QtNC90YvQuSDQv9C+0YDRgiDQtNC70Y8g0KDQtdGC0YDQvtCR0L7QutGBOiB7MH0iLCAidXNiTW91bnRzIjogItCf0YDQuNC80L7QvdGC0LjRgNC+0LLQsNC90L3Ri9C1IFVTQi3QtNC40YHQutC4OiIsICJ1c2JNb3VudEl0ZW0iOiAiICAgLSB7MH0gKNGB0LLQvtCx0L7QtNC90L4gezF9INCc0JEpIiwgIm5vVXNiTW91bnRzIjogItCd0LUg0L3QsNC50LTQtdC90L4g0L/RgNC40LzQvtC90YLQuNGA0L7QstCw0L3QvdGL0YUgVVNCLdC00LjRgdC60L7QsiDQsiAvdG1wL21udC8qIiwgImdhbWVIaW50cyI6ICLQndCw0LnQtNC10L3RiyDQv9C+0YXQvtC20LjQtSDQv9Cw0L/QutC4INGBINC40LPRgNCw0LzQuDoiLCAicHJldkluc3RhbGwiOiAi0J7QsdC90LDRgNGD0LbQtdC90LAg0L/RgNC10LTRi9C00YPRidCw0Y8g0YPRgdGC0LDQvdC+0LLQutCwINCg0LXRgtGA0L7QkdC+0LrRgSAo0L/QvtGA0YI6IHswfSwg0L/QsNC/0LrQsDogezF9KS4iLCAicHJvbXB0UmVidWlsZCI6ICLQn9Cw0L/QutCwIGRpc3QvINGD0LbQtSDRgdGD0YnQtdGB0YLQstGD0LXRgi4g0J/QtdGA0LXRgdC+0LHRgNCw0YLRjCDQv9GA0L7QtdC60YIg0L/QtdGA0LXQtCDQt9Cw0LPRgNGD0LfQutC+0Lk/ICh5L04pIiwgImJ1aWxkSGVhZGVyIjogItCh0LHQvtGA0LrQsCDQv9GA0LjQu9C+0LbQtdC90LjRjyAobnBtIHJ1biBidWlsZCkiLCAibnBtSW5zdGFsbCI6ICLQo9GB0YLQsNC90LDQstC70LjQstCw0Y4g0LfQsNCy0LjRgdC40LzQvtGB0YLQuCAobnBtIGluc3RhbGwpLi4uIiwgImVyck5wbUluc3RhbGwiOiAi0J7RiNC40LHQutCwIG5wbSBpbnN0YWxsIiwgImVyck5wbUJ1aWxkIjogItCe0YjQuNCx0LrQsCBucG0gcnVuIGJ1aWxkIiwgImVyck5vRGlzdCI6ICLQndC1INC90LDQudC00LXQvdCwINC/0LDQv9C60LAg0YHQsdC+0YDQutC4IHswfSAoaW5kZXguaHRtbCkuINCj0YHRgtCw0L3QvtCy0LjRgtC1IE5vZGUuanMg0L3QsCBXaW5kb3dzIDExINC4INCy0YvQv9C+0LvQvdC40YLQtSBucG0gcnVuIGJ1aWxkLiIsICJkaXN0UmVhZHkiOiAi0KHQsdC+0YDQutCwINCz0L7RgtC+0LLQsDogezB9IiwgImVyck5vT3BrZyI6ICLQndCwINGA0L7Rg9GC0LXRgNC1INC90LUg0YPRgdGC0LDQvdC+0LLQu9C10L0gRW50d2FyZSAoL29wdC9iaW4vb3BrZykuXG7QodC90LDRh9Cw0LvQsCDQstC60LvRjtGH0LjRgtC1INCyINCw0LTQvNC40L3QutC1IEtlZW5ldGljINC60L7QvNC/0L7QvdC10L3RgiDCq9Cf0L7QtNC00LXRgNC20LrQsCDQvtGC0LrRgNGL0YLRi9GFINC/0LDQutC10YLQvtCyIE9QS0fCuyDQuCDRg9GB0YLQsNC90L7QstC40YLQtSBFbnR3YXJlIChtaXBzZWwpINC90LAgVVNCLdC00LjRgdC6LCDQt9Cw0YLQtdC8INC30LDQv9GD0YHRgtC40YLQtSDRgdC60YDQuNC/0YIg0L/QvtCy0YLQvtGA0L3Qvi4iLCAicHJvbXB0QnVzeVBvcnQiOiAi0J/QvtGA0YIgezB9INGD0LbQtSDQt9Cw0L3Rj9GCLiDQn9GA0L7QtNC+0LvQttC40YLRjCDQstGB0ZEg0YDQsNCy0L3QviDQuNC70Lgg0LLQstC10YHRgtC4INC00YDRg9Cz0L7QuSDQv9C+0YDRgj8gW0VudGVyID0g0LDQstGC0L4gezF9LCDRh9C40YHQu9C+ID0g0L/QvtGA0YJdIiwgInByb21wdFdlYlBvcnQiOiAi0J/QvtGA0YIg0LTQu9GPINCy0LXQsS3QuNC90YLQtdGA0YTQtdC50YHQsCDQoNC10YLRgNC+0JHQvtC60YEg0L3QsCDRgNC+0YPRgtC10YDQtSBbRW50ZXIgPSB7MH1dIiwgImVyclBvcnRPY2N1cGllZCI6ICLQn9C+0YDRgiB7MH0g0YPQttC1INC30LDQvdGP0YIg0LTRgNGD0LPQuNC8INGB0LXRgNCy0LjRgdC+0LwgKNC90LDQv9GA0LjQvNC10YAsIEhvbWUgQXNzaXN0YW50IC8g0JDQu9C40YHQsCAvINCy0LXQsS3QsNC00LzQuNC90LrQvtC5KS4g0JLRi9Cx0LXRgNC40YLQtSDRgdCy0L7QsdC+0LTQvdGL0Lkg0L/QvtGA0YIuIiwgInByb21wdEdhbWVzSGludCI6ICLQn9GD0YLRjCDQuiDQv9Cw0L/QutC1INGBIFJPTS3RhNCw0LnQu9Cw0LzQuCDQvdCwIFVTQi3QtNC40YHQutC1INGA0L7Rg9GC0LXRgNCwIFtFbnRlciA9IHswfSwgJy0nID0g0LHQtdC3IC9yb21zL10iLCAicHJvbXB0R2FtZXNNYW51YWwiOiAi0J/Rg9GC0Ywg0Log0L/QsNC/0LrQtSDRgSDQuNCz0YDQsNC80Lgg0L3QsCBVU0It0LTQuNGB0LrQtSAo0L3QsNC/0YDQuNC80LXRgCAvdG1wL21udC9VU0IvR2FtZXMpINC40LvQuCBFbnRlciDRh9GC0L7QsdGLINC/0YDQvtC/0YPRgdGC0LjRgtGMIiwgImluc3RhbGxIZWFkZXIiOiAi0KPRgdGC0LDQvdC+0LLQutCwINCg0LXRgtGA0L7QkdC+0LrRgSDQvdCwIHswfSAo0L/QvtGA0YIgezF9KSIsICJpbnN0YWxsaW5nTmdpbngiOiAi0KPRgdGC0LDQvdCw0LLQu9C40LLQsNGOIE5naW54INCyIEVudHdhcmUgKG9wa2cgaW5zdGFsbCBuZ2lueCkuLi4iLCAibmdpbnhJbnN0YWxsZWRPayI6ICJOZ2lueCDRg9GB0YLQsNC90L7QstC70LXQvS4iLCAiY3JlYXRpbmdDb25mIjogItCh0L7Qt9C00LDRjiDQuNC30L7Qu9C40YDQvtCy0LDQvdC90YvQuSDQutC+0L3RhNC40LMgTmdpbngg0Lgg0YDQtdC30LXRgNCy0L3Rg9GOINC60L7Qv9C40Y4gKNGB0YPRidC10YHRgtCy0YPRjtGJ0LjQtSDQtNC+0LzQtdC90Ysg0L3QtSDQt9Cw0YLRgNCw0LPQuNCy0LDRjtGC0YHRjykuLi4iLCAidXBsb2FkaW5nRGlzdCI6ICLQl9Cw0LPRgNGD0LbQsNGOINGB0LHQvtGA0LrRgyBkaXN0LyDQvdCwINGA0L7Rg9GC0LXRgCDQsiB7MH0gKNGH0LXRgNC10LcgdGFyIHwgc3NoKS4uLiIsICJlcnJVcGxvYWQiOiAi0J7RiNC40LHQutCwINC/0LXRgNC10LTQsNGH0Lgg0YTQsNC50LvQvtCyINGB0LHQvtGA0LrQuCDQvdCwINGA0L7Rg9GC0LXRgC4iLCAidXBsb2FkT2siOiAi0KTQsNC50LvRiyDQv9GA0LjQu9C+0LbQtdC90LjRjyDQt9Cw0LPRgNGD0LbQtdC90Ysg0L3QsCBVU0It0LTQuNGB0Log0YDQvtGD0YLQtdGA0LAuIiwgImVyck5naW54VGVzdCI6ICLQn9GA0L7QstC10YDQutCwIG5naW54IC10INC90LUg0L/RgNC+0YjQu9CwISDQktGB0LUg0LjQt9C80LXQvdC10L3QuNGPINCw0LLRgtC+0LzQsNGC0LjRh9C10YHQutC4INC+0YLQvNC10L3QtdC90YsgKEhvbWUgQXNzaXN0YW50IC8g0JDQu9C40YHQsCDQvdC1INC30LDRgtGA0L7QvdGD0YLRiyk6XG57MH0iLCAiaW5zdGFsbERvbmVIZWFkZXIiOiAi0KPRgdGC0LDQvdC+0LLQutCwINC30LDQstC10YDRiNC10L3QsCDRg9GB0L/QtdGI0L3QviEiLCAibG9jYWxVcmwiOiAi0JvQvtC60LDQu9GM0L3Ri9C5INCw0LTRgNC10YEg0LIg0LTQvtC80LDRiNC90LXQuSDRgdC10YLQuDogaHR0cDovL3swfTp7MX0vIiwgInJvbXNVcmwiOiAi0JrQsNGC0LDQu9C+0LMg0LjQs9GAINGBIFVTQi3QtNC40YHQutCwOiBodHRwOi8vezB9OnsxfS9yb21zLyIsICJrZWVuZG5zVGl0bGUiOiAi0KfRgtC+INGB0LTQtdC70LDRgtGMINCyINC/0LDQvdC10LvQuCBLZWVuZXRpYyDQtNC70Y8g0LTQvtGB0YLRg9C/0LAg0L/QviDQtNC+0LzQtdC90YMgKEtlZW5ETlMgSFRUUFMpOiIsICJrZWVuZG5zU3RlcDEiOiAiICAxLiDQntGC0LrRgNC+0LnRgtC1IMKr0KHQtdGC0LXQstGL0LUg0L/RgNCw0LLQuNC70LAgLT4g0JTQvtC80LXQvdC90YvQtSDQuNC80LXQvdCwIChLZWVuRE5TKcK7LiIsICJrZWVuZG5zU3RlcDIiOiAiICAyLiDQkiDQsdC70L7QutC1IMKr0JTQvtGB0YLRg9C/INC6INCy0LXQsS3Qv9GA0LjQu9C+0LbQtdC90LjRj9C8INC00L7QvNCw0YjQvdC10Lkg0YHQtdGC0LjCuyDQvdCw0LbQvNC40YLQtSDCq9CU0L7QsdCw0LLQuNGC0YzCuyAo0YHRg9GJ0LXRgdGC0LLRg9GO0YnQuNC1INC00L7QvNC10L3RiyBIb21lIEFzc2lzdGFudCAvINCQ0LvQuNGB0Ysg0L3QtSDRgtGA0L7Qs9Cw0LnRgtC1KToiLCAia2VlbmRuc1N1YiI6ICIgICAgIC0g0JjQvNGPICjQv9C+0LTQtNC+0LzQtdC9KTog0L3QsNC/0YDQuNC80LXRgCByZXRybyAo0L/QvtC70YPRh9C40YLRgdGPIGh0dHBzOi8vcmV0cm8uPNCy0LDRiC3QtNC+0LzQtdC9Pi5rZWVuZXRpYy5saW5rKSIsICJrZWVuZG5zVGFyZ2V0IjogIiAgICAgLSDQm9C+0LrQsNC70YzQvdGL0LkgSVA6IHswfSAgIHwgICDQn9C+0YDRgiBUQ1A6IHsxfSIsICJrZWVuZG5zU3RlcDMiOiAiICAzLiDQntGC0LrRgNC+0LnRgtC1INGB0LDQudGCINC/0L4gaHR0cHM6Ly8uLi4gLT4gwqvQkdC40LHQu9C40L7RgtC10LrQsCAtPiDQodC10YLQtdCy0YvQtSDQtNC40YHQutC4wrsgLT4g0YPQutCw0LbQuNGC0LUgL3JvbXMvINC40LvQuCDQutC+0L3QutGA0LXRgtC90YPRjiDQv9C+0LTQv9Cw0L/QutGDINCy0LjQtNCwIC9yb21zL0FyY2hpdi/QktCw0YjQsNCf0LDQv9C60LAvICjQuNC70Lgg0L3QsNC20LzQuNGC0LUgwqvQndCw0LnRgtC4INC00LjRgdC60LjCuykuIiwgInVuaW5zdGFsbEhlYWRlciI6ICLQkdC10LfQvtC/0LDRgdC90L7QtSDRg9C00LDQu9C10L3QuNC1INCg0LXRgtGA0L7QkdC+0LrRgSDRgSB7MH0iLCAib3RoZXJOZ2lueFdhcm4iOiAi0J3QsNC50LTQtdC90Ysg0YHRgtC+0YDQvtC90L3QuNC1INGB0LDQudGC0Ysv0YHQtdGA0LLQuNGB0Ysg0LIgTmdpbnggKEhvbWUgQXNzaXN0YW50IC8g0JDQu9C40YHQsCDQuCDQtNGALikg4oCUINGB0LDQvCBOZ2lueCDQndCVINCx0YPQtNC10YIg0YPQtNCw0LvRkdC9INC40LvQuCDQvtGB0YLQsNC90L7QstC70LXQvSwg0YLQvtC70YzQutC+INCw0LrQutGD0YDQsNGC0L3QviDQv9C10YDQtdC30LDQs9GA0YPQt9C40YLRgdGPLiIsICJwcm9tcHRSZW1vdmVOZ2lueCI6ICJOZ2lueCDRg9GB0YLQsNC90LDQstC70LjQstCw0LvRgdGPINGC0L7Qu9GM0LrQviDQtNC70Y8g0KDQtdGC0YDQvtCR0L7QutGBLiDQo9C00LDQu9C40YLRjCDQv9Cw0LrQtdGCIG5naW54INC/0L7Qu9C90L7RgdGC0YzRjj8gKHkvTikiLCAicHJvbXB0Q29uZmlybVVuaW5zdGFsbCI6ICLQo9C00LDQu9C40YLRjCDRhNCw0LnQu9GLINCy0LXQsS3QuNC90YLQtdGA0YTQtdC50YHQsCDQoNC10YLRgNC+0JHQvtC60YEgKC9vcHQvdmFyL3d3dy9yZXRyb2JveCkg0Lgg0LXQs9C+INC60L7QvdGE0LjQsyBOZ2lueD8g0JLQsNGI0LggUk9NLdGLINC90LAgVVNCLdC00LjRgdC60LUg0L3QtSDRgtGA0L7Qs9Cw0Y7RgtGB0Y8uICh5L04pIiwgInVuaW5zdGFsbENhbmNlbGxlZCI6ICLQo9C00LDQu9C10L3QuNC1INC+0YLQvNC10L3QtdC90L4uIiwgInVuaW5zdGFsbE9rIjogItCg0LXRgtGA0L7QkdC+0LrRgSDQv9C+0LvQvdC+0YHRgtGM0Y4g0YPQtNCw0LvRkdC9LiDQlNGA0YPQs9C40LUg0YHQtdGA0LLQuNGB0YsgKEhvbWUgQXNzaXN0YW50IC8g0JDQu9C40YHQsCkg0Lgg0L/QsNC/0LrQsCDRgSDQuNCz0YDQsNC80Lgg0L3QsCBVU0Ig0L3QtSDQt9Cw0YLRgNC+0L3Rg9GC0YsuIiwgInVuaW5zdGFsbEtlZW5kbnMiOiAi0JXRgdC70Lgg0LLRiyDQtNC+0LHQsNCy0LvRj9C70Lgg0L/QvtC00LTQvtC80LXQvSDQsiBLZWVuRE5TINGA0L7Rg9GC0LXRgNCwLCDRg9C00LDQu9C40YLQtSDQtdCz0L4g0LLRgNGD0YfQvdGD0Y4g0LIgwqvQodC10YLQtdCy0YvQtSDQv9GA0LDQstC40LvQsCAtPiDQlNC+0LzQtdC90L3Ri9C1INC40LzQtdC90LDCuy4iLCAidW5pbnN0YWxsUmVzdWx0IjogItCg0LXQt9GD0LvRjNGC0LDRgiDRg9C00LDQu9C10L3QuNGPOlxuezB9IiwgIm1haW5IZWFkZXIiOiAi0KDQtdGC0YDQvtCR0L7QutGBIDgt0JHQuNGCIOKAlCDQnNC10L3QtdC00LbQtdGAINGD0YHRgtCw0L3QvtCy0LrQuCDQvdCwIEtlZW5ldGljIChXaW5kb3dzIDExKSIsICJwcm9tcHRSb3V0ZXJJcCI6ICJJUC3QsNC00YDQtdGBINC40LvQuCDRhdC+0YHRgiDRgNC+0YPRgtC10YDQsCBLZWVuZXRpYyBbRW50ZXIgPSAxOTIuMTY4LjEuMV0iLCAicHJvbXB0U3NoUG9ydCI6ICJTU0gt0L/QvtGA0YIgRW50d2FyZSDQvdCwIEtlZW5ldGljICjQvtCx0YvRh9C90L4gMjIyKSBbRW50ZXIgPSAyMjJdIiwgImNvbm5lY3RpbmdBdWRpdCI6ICLQn9C+0LTQutC70Y7Rh9Cw0Y7RgdGMINC6IHswfUB7MX06ezJ9INC00LvRjyDQsNGD0LTQuNGC0LAuLi4iLCAicGFzc3dvcmRIaW50IjogIijQldGB0LvQuCDQv9C+0LTQutC70Y7Rh9C10L3RiyDQstC/0LXRgNCy0YvQtSwg0LLQstC10LTQuNGC0LUg0L/QsNGA0L7Qu9GMIEVudHdhcmUg4oCUINC/0L4g0YPQvNC+0LvRh9Cw0L3QuNGOIGtlZW5ldGljKSIsICJtZW51VGl0bGUiOiAi0JLRi9Cx0LXRgNC40YLQtSDQtNC10LnRgdGC0LLQuNC1OiIsICJtZW51MSI6ICIgIFsxXSDQo9GB0YLQsNC90L7QstC40YLRjCAvINC+0LHQvdC+0LLQuNGC0Ywg0KDQtdGC0YDQvtCR0L7QutGBINC90LAg0YDQvtGD0YLQtdGA0LUgKNCx0LXQt9C+0L/QsNGB0L3Qviwg0L3QsCDRgdCy0L7QsdC+0LTQvdC+0Lwg0L/QvtGA0YLRgykiLCAibWVudTIiOiAiICBbMl0g0KLQvtC70YzQutC+INC/0YDQvtCy0LXRgNC40YLRjCDQuCDQstGL0LnRgtC4ICjQvdC40YfQtdCz0L4g0L3QtSDQvNC10L3Rj9GC0YwpIiwgIm1lbnUzIjogIiAgWzNdINCj0LTQsNC70LjRgtGMINCg0LXRgtGA0L7QkdC+0LrRgSDRgSDRgNC+0YPRgtC10YDQsCAo0L3QtSDQt9Cw0YLRgNCw0LPQuNCy0LDRjyBIb21lIEFzc2lzdGFudCAvINCQ0LvQuNGB0YMg0Lgg0LjQs9GA0YspIiwgInByb21wdE1lbnUiOiAi0JLQsNGIINCy0YvQsdC+0YAgWzEvMi8zXSIsICJtZW51Tm9uZSI6ICLQlNC10LnRgdGC0LLQuNC1INC90LUg0LLRi9Cx0YDQsNC90L4sINCy0YvRhdC+0LQuIiwgImF1ZGl0RG9uZSI6ICLQkNGD0LTQuNGCINC30LDQstC10YDRiNGR0L0uINCY0LfQvNC10L3QtdC90LjRjyDQvdCwINGA0L7Rg9GC0LXRgCDQvdC1INCy0L3QvtGB0LjQu9C40YHRjC4iLCAicG9ydENsb3NlZFdhcm4iOiAi0J/QvtGA0YIgU1NIIHswfSDQvdCwIHsxfSDRgdC10LnRh9Cw0YEg0LfQsNC60YDRi9GCIChDb25uZWN0aW9uIHJlZnVzZWQgLyDRgtCw0LnQvNCw0YPRgikuIiwgInJvdXRlclJlYWNoYWJsZUh0dHAiOiAi0KHQsNC8INGA0L7Rg9GC0LXRgCB7MH0g0L7RgtCy0LXRh9Cw0LXRgiDQvdCwINC/0L7RgNGC0YMgODAgKNCy0LXQsS3QuNC90YLQtdGA0YTQtdC50YEgS2VlbmV0aWMg0LTQvtGB0YLRg9C/0LXQvSkuIiwgInJvdXRlclVucmVhY2hhYmxlIjogItCg0L7Rg9GC0LXRgCB7MH0g0L3QtSDQvtGC0LLQtdGH0LDQtdGCINC00LDQttC1INC90LAg0L/QvtGA0YIgODAg4oCUINC/0YDQvtCy0LXRgNGM0YLQtSBJUC3QsNC00YDQtdGBINGA0L7Rg9GC0LXRgNCwLiIsICJmb3VuZEFsdFBvcnQyMiI6ICLQntCx0L3QsNGA0YPQttC10L0g0L7RgtC60YDRi9GC0YvQuSDQv9C+0YDRgiAyMiAo0L7QsdGL0YfQvdC+INGN0YLQviDQstGB0YLRgNC+0LXQvdC90YvQuSBDTEkgU1NIINGA0L7Rg9GC0LXRgNCwIEtlZW5ldGljINGBINC70L7Qs9C40L3QvtC8IGFkbWluLCDQsCDQvdC1IEVudHdhcmUpLiIsICJmb3VuZEFsdEVudHdhcmVQb3J0IjogItCe0LHQvdCw0YDRg9C20LXQvSDQvtGC0LrRgNGL0YLRi9C5INCw0LvRjNGC0LXRgNC90LDRgtC40LLQvdGL0LkgU1NILdC/0L7RgNGCIHswfSDigJQg0LLQvtC30LzQvtC20L3QviwgRW50d2FyZSBEcm9wYmVhciDRgdC70YPRiNCw0LXRgiDQvdCwINC90ZHQvC4iLCAicHJvbXB0VHJ5UG9ydCI6ICLQn9C+0L/RgNC+0LHQvtCy0LDRgtGMINC/0L7QtNC60LvRjtGH0LjRgtGM0YHRjyDQutCw0Logcm9vdCDQuiDQv9C+0YDRgtGDIHswfT8gKHkvTikiLCAiZW50d2FyZUd1aWRlIjogItCf0L7Rh9C10LzRgyDQv9C+0YDRgiAyMjIg0LfQsNC60YDRi9GCINC4INC60LDQuiDQv9GA0L7QstC10YDQuNGC0YwgRW50d2FyZSAvINC/0LDRgNC+0LvRjDpcbiAgMS4g0J7RgtC60YDQvtC50YLQtSDQstC10LEt0LDQtNC80LjQvdC60YMg0YDQvtGD0YLQtdGA0LAgaHR0cDovL3swfSAtPiDCq9Ce0LHRidC40LUg0L3QsNGB0YLRgNC+0LnQutC4wrsgLT4gwqvQmNC30LzQtdC90LjRgtGMINC90LDQsdC+0YAg0LrQvtC80L/QvtC90LXQvdGC0L7QssK7XG4gICAgINC4INGD0LHQtdC00LjRgtC10YHRjCwg0YfRgtC+INGD0YHRgtCw0L3QvtCy0LvQtdC9INC60L7QvNC/0L7QvdC10L3RgiDCq9Cf0L7QtNC00LXRgNC20LrQsCDQvtGC0LrRgNGL0YLRi9GFINC/0LDQutC10YLQvtCyIE9QS0fCuy5cbiAgMi4g0J/QtdGA0LXQudC00LjRgtC1INCyIMKr0KPQv9GA0LDQstC70LXQvdC40LXCuyAtPiDCq9Cf0YDQuNC70L7QttC10L3QuNGPwrsgLT4gwqtPUEtHwrsg0Lgg0L/RgNC+0LLQtdGA0YzRgtC1LCDRh9GC0L4g0LLRi9Cx0YDQsNC90LAg0YHQuNGB0YLQtdC80LAgRW50d2FyZSDQvdCwIFVTQi3QtNC40YHQutC1LlxuICAzLiDQodGC0LDQvdC00LDRgNGC0L3Ri9C5INC/0LDRgNC+0LvRjCBFbnR3YXJlICjQu9C+0LPQuNC9IHJvb3QsINC/0L7RgNGCIDIyMik6IGtlZW5ldGljICjQvdCwINGB0YLQsNGA0YvRhSDQv9GA0L7RiNC40LLQutCw0YU6IHp5eGVsKS5cbiAgNC4g0JXRgdC70Lgg0L/QsNGA0L7Qu9GMINC80LXQvdGP0LvQuCDQuCDQt9Cw0LHRi9C70Lg6INC+0YLQutGA0L7QudGC0LUg0L3QsCBXaW5kb3dzINGB0LXRgtC10LLRg9GOINC/0LDQv9C60YMgVVNCLdC00LjRgdC60LAg0YDQvtGD0YLQtdGA0LAgKNC40LvQuCDQv9C+0LTQutC70Y7Rh9C40YLQtSDRhNC70LXRiNC60YMg0Log0J/QmiksXG4gICAgINCyINC/0LDQv9C60LUgRW50d2FyZSDQv9GA0L7QstC10YDRjNGC0LUv0YHQsdGA0L7RgdGM0YLQtSDQv9Cw0YDQvtC70Ywg0LIg0YTQsNC50LvQtSBldGMvc2hhZG93ICjQuNC70Lgg0L/QtdGA0LXRg9GB0YLQsNC90L7QstC40YLQtSDQv9Cw0LrQtdGCIGRyb3BiZWFyKS4iLCAiZXJyQXV0aEZhaWxlZCI6ICLQndC10LLQtdGA0L3Ri9C5INC/0LDRgNC+0LvRjCDQtNC70Y8gezB9QHsxfTp7Mn0gKFNTSCDQvtGC0LrQu9C+0L3QuNC7INCw0LLRgtC+0YDQuNC30LDRhtC40Y4pLlxu0J/QviDRg9C80L7Qu9GH0LDQvdC40Y4g0LTQu9GPIEVudHdhcmUgKHJvb3QpINC/0LDRgNC+0LvRjDoga2VlbmV0aWMgKNC40LvQuCDQv9GD0YHRgtC+0LkgLyB6eXhlbCkuXG7QldGB0LvQuCDQv9Cw0YDQvtC70Ywg0LjQt9C80LXQvdGR0L0g0Lgg0LfQsNCx0YvRgiDigJQg0YHQsdGA0L7RgdGM0YLQtSDRhdC10Ygg0LIg0YTQsNC50LvQtSBldGMvc2hhZG93INC90LAgVVNCLdGA0LDQt9C00LXQu9C1IEVudHdhcmUg0LjQu9C4INGH0LXRgNC10Lcg0LLQtdCxLdCw0LTQvNC40L3QutGDL9C/0LXRgNC10YPRgdGC0LDQvdC+0LLQutGDINC/0LDQutC10YLQsCBkcm9wYmVhci4iLCAibmdpbnhGaXJtd2FyZU5vdGUiOiAi0JIg0L/RgNC+0YjQuNCy0LrQtSBLZWVuZXRpYyDRgNCw0LHQvtGC0LDQtdGCINCy0YHRgtGA0L7QtdC90L3Ri9C5IG5naW54ICjQv9C+0YDRgtGLIDgwLzQ0MyksINCwINCyIEVudHdhcmUg0L/QsNC60LXRgiBuZ2lueCDQtdGJ0ZEg0L3QtSDRg9GB0YLQsNC90L7QstC70LXQvSDigJQg0YPRgdGC0LDQvdC+0LLQuNC8INC+0YLQtNC10LvRjNC90YvQuSBFbnR3YXJlIG5naW54INC90LAg0YHQstC+0Lkg0YHQstC+0LHQvtC00L3Ri9C5INC/0L7RgNGCLiIsICJyb21zQXV0b01hcHBlZCI6ICJVU0It0LTQuNGB0LrQuCDQv9C+0LTQutC70Y7Rh9C10L3RiyDQsiAvcm9tcy8g0LDQstGC0L7QvNCw0YLQuNGH0LXRgdC60LggKNC/0L7QtNC00LXRgNC20LjQstCw0Y7RgtGB0Y8g0LvRjtCx0YvQtSDQv9Cw0L/QutC4INC4INC/0L7QtNC/0LDQv9C60LgpLiIsICJyb21zVXJsSGludCI6ICLQkiDQv9GA0LjQu9C+0LbQtdC90LjQuCDQsiDCq9Ch0LXRgtC10LLRi9GFINC00LjRgdC60LDRhcK7INC80L7QttC90L4g0L/QvtC00LrQu9GO0YfQuNGC0Ywg0LLQtdGB0YwgL3JvbXMvINC40LvQuCDQutC+0L3QutGA0LXRgtC90YPRjiDQv9C+0LTQv9Cw0L/QutGDICjQvdCw0L/RgNC40LzQtdGAIC9yb21zL0FyY2hpdi/QmNCz0YDRiy8pLiJ9'
$L = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($StringsB64)) | ConvertFrom-Json

function Msg([string]$Key, [object[]]$FmtArgs = @()) {
  $val = [string]($L.$Key)
  if ($FmtArgs -and $FmtArgs.Count -gt 0) {
    return [string]::Format($val, $FmtArgs)
  }
  return $val
}

$ProjectRoot = Split-Path -Parent $PSScriptRoot
$DistDir = Join-Path $ProjectRoot 'dist'

function Write-Header([string]$Text) {
  Write-Host ''
  Write-Host '============================================================' -ForegroundColor DarkCyan
  Write-Host ('  ' + $Text) -ForegroundColor Cyan
  Write-Host '============================================================' -ForegroundColor DarkCyan
}

function Write-Info([string]$Text)  { Write-Host "[INFO] $Text" -ForegroundColor Gray }
function Write-Ok([string]$Text)    { Write-Host "[OK]   $Text" -ForegroundColor Green }
function Write-Warn([string]$Text)  { Write-Host "[WARN] $Text" -ForegroundColor Yellow }
function Write-Err([string]$Text)   { Write-Host "[ERR]  $Text" -ForegroundColor Red }

function Assert-WinTools {
  if (-not (Get-Command ssh -ErrorAction SilentlyContinue)) {
    throw (Msg 'errNoSsh')
  }
  if (-not (Get-Command tar -ErrorAction SilentlyContinue)) {
    throw (Msg 'errNoTar')
  }
}

function Test-TcpPort([string]$TargetHost, [int]$Port, [int]$TimeoutMs = 1500) {
  $client = New-Object System.Net.Sockets.TcpClient
  try {
    $iar = $client.BeginConnect($TargetHost, $Port, $null, $null)
    if (-not $iar.AsyncWaitHandle.WaitOne($TimeoutMs, $false)) {
      return $false
    }
    $client.EndConnect($iar)
    return $true
  } catch {
    return $false
  } finally {
    try { $client.Close() } catch {}
  }
}

function Resolve-SshPort([string]$TargetHost, [int]$Port) {
  if (Test-TcpPort -TargetHost $TargetHost -Port $Port -TimeoutMs 1800) {
    return $Port
  }

  Write-Err (Msg 'portClosedWarn' @($Port, $TargetHost))
  if (Test-TcpPort -TargetHost $TargetHost -Port 80 -TimeoutMs 1200) {
    Write-Info (Msg 'routerReachableHttp' @($TargetHost))
  } else {
    Write-Warn (Msg 'routerUnreachable' @($TargetHost))
  }

  foreach ($alt in @(222, 2222, 2200, 22)) {
    if ($alt -eq $Port) { continue }
    if (Test-TcpPort -TargetHost $TargetHost -Port $alt -TimeoutMs 1200) {
      if ($alt -eq 22) {
        Write-Warn (Msg 'foundAltPort22')
      } else {
        Write-Ok (Msg 'foundAltEntwarePort' @($alt))
      }
      Write-Info ("[AUTO] Using reachable SSH port $alt")
      return $alt
    }
  }

  throw (Msg 'entwareGuide' @($TargetHost))
}

function Invoke-RouterSsh([string]$TargetHost, [int]$Port, [string]$User, [string]$ScriptText, [switch]$AllowFailure) {
  $normalized = (($ScriptText -replace "`r`n", "`n").TrimEnd("`n") + "`n")
  $sshArgs = @(
    '-p', "$Port",
    '-o', 'ConnectTimeout=8',
    '-o', 'ServerAliveInterval=10',
    '-o', 'StrictHostKeyChecking=accept-new',
    "$User@$TargetHost",
    "tr -d '\r' | sh"
  )
  $prevPref = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    $output = $normalized | & ssh @sshArgs 2>&1
    $code = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $prevPref
  }
  $joined = ($output | ForEach-Object { "$_" }) -join "`n"
  if (-not $AllowFailure -and $code -ne 0) {
    if ($joined -match 'Permission denied|Authentication failed|Too many authentication failures') {
      throw (Msg 'errAuthFailed' @($User, $TargetHost, $Port))
    }
    throw (Msg 'errSshExit' @($code, $joined.Trim()))
  }
  return [pscustomobject]@{
    ExitCode = $code
    Output   = $joined
  }
}

function Get-RouterAudit([string]$TargetHost, [int]$Port, [string]$User) {
  $auditScript = @'
echo "===ARCH==="
uname -m 2>/dev/null || echo "unknown"
echo "===MEM==="
free -m 2>/dev/null | awk 'NR==2{print $2" "$3" "$4}' || echo "0 0 0"
echo "===OPKG==="
if [ -x /opt/bin/opkg ]; then echo "yes"; else echo "no"; fi
echo "===NGINX_BIN==="
if [ -x /opt/sbin/nginx ] || [ -x /opt/bin/nginx ]; then echo "yes"; else echo "no"; fi
echo "===NGINX_RUNNING==="
if ps w 2>/dev/null | grep -E '/opt/(s)?bin/nginx' | grep -v grep >/dev/null 2>&1; then echo "yes"; else echo "no"; fi
echo "===PORTS==="
(netstat -tuln 2>/dev/null || ss -tuln 2>/dev/null) | awk '{for(i=1;i<=NF;i++) if($i ~ /:[0-9]+$/){print $i; break}}' | sed 's/.*://' | sort -nu | tr '\n' ' '
echo ""
echo "===NGINX_CONFS==="
for f in /opt/etc/nginx/nginx.conf /opt/etc/nginx/conf.d/*.conf /opt/etc/nginx/sites-enabled/* /opt/etc/nginx/vhost.d/*.conf; do
  [ -f "$f" ] && echo "FILE:$f"
done
echo "===NGINX_SERVICES==="
grep -RniE "homeassistant|home-assistant|8123|alice|yandex|keenetic|server_name|listen " /opt/etc/nginx/ 2>/dev/null | head -n 40
echo "===INIT_SERVICES==="
ls /opt/etc/init.d/ 2>/dev/null | tr '\n' ' '
echo ""
echo "===USB_MOUNTS==="
for d in /tmp/mnt/*; do
  [ -d "$d" ] || continue
  avail=$(df -Pm "$d" 2>/dev/null | awk 'NR==2{print $4}')
  echo "MNT:$d|AVAIL_MB:${avail:-0}"
  find "$d" -maxdepth 3 -type d 2>/dev/null | grep -iE '/(games|roms|rom|dendy|nes|sega|snes)$' | head -n 12 | sed 's/^/HINT:/'
done
echo "===MANIFEST==="
if [ -f /opt/etc/retrobox-manifest.json ]; then
  cat /opt/etc/retrobox-manifest.json
else
  echo "NONE"
fi
'@

  $res = Invoke-RouterSsh -TargetHost $TargetHost -Port $Port -User $User -ScriptText $auditScript
  $raw = $res.Output

  $sections = @{}
  $currentKey = ''
  foreach ($line in ($raw -split "`r?`n")) {
    if ($line -match '^===([A-Z_]+)===$') {
      $currentKey = $matches[1]
      $sections[$currentKey] = New-Object System.Collections.Generic.List[string]
    } elseif ($currentKey) {
      $sections[$currentKey].Add($line)
    }
  }

  $occupiedPorts = New-Object System.Collections.Generic.HashSet[int]
  $portLine = ($sections['PORTS'] -join ' ').Trim()
  foreach ($pToken in ($portLine -split '\s+')) {
    $parsedPort = 0
    if ([int]::TryParse($pToken, [ref]$parsedPort) -and $parsedPort -gt 0) {
      [void]$occupiedPorts.Add($parsedPort)
    }
  }
  foreach ($svcLine in $sections['NGINX_SERVICES']) {
    if ($svcLine -match 'listen\s+(?:[0-9\.]+:)?([0-9]+)') {
      [void]$occupiedPorts.Add([int]$matches[1])
    }
  }
  # Reserve standard Keenetic / WebDAV / Home Assistant / HTTPS ports
  foreach ($reserved in @(22, 53, 80, 222, 443, 3000, 5005, 5006, 8080, 8123, 8443)) {
    [void]$occupiedPorts.Add($reserved)
  }

  $chosenFreePort = 8088
  while ($occupiedPorts.Contains($chosenFreePort) -and $chosenFreePort -lt 9999) {
    $chosenFreePort++
  }

  $mounts = @()
  $hints = @()
  foreach ($line in $sections['USB_MOUNTS']) {
    if ($line -match '^MNT:(.+)\|AVAIL_MB:(\d+)$') {
      $mounts += [pscustomobject]@{ Path = $matches[1]; AvailMb = [int]$matches[2] }
    } elseif ($line -match '^HINT:(.+)$') {
      $hints += $matches[1]
    }
  }

  $manifestRaw = ($sections['MANIFEST'] -join "`n").Trim()
  $manifestObj = $null
  if ($manifestRaw -and $manifestRaw -ne 'NONE') {
    try { $manifestObj = $manifestRaw | ConvertFrom-Json } catch {}
  }

  return [pscustomobject]@{
    Arch             = ($sections['ARCH'] -join '').Trim()
    MemRaw           = ($sections['MEM'] -join '').Trim()
    HasOpkg          = (($sections['OPKG'] -join '').Trim() -eq 'yes')
    HasNginx         = (($sections['NGINX_BIN'] -join '').Trim() -eq 'yes')
    NginxRunning     = (($sections['NGINX_RUNNING'] -join '').Trim() -eq 'yes')
    RawPorts         = $portLine
    OccupiedPorts    = $occupiedPorts
    SuggestedPort    = $chosenFreePort
    NginxConfs       = @($sections['NGINX_CONFS'] | Where-Object { $_ -like 'FILE:*' } | ForEach-Object { $_.Substring(5) })
    NginxServiceHits = @($sections['NGINX_SERVICES'] | Where-Object { $_.Trim() -ne '' })
    InitServices     = ($sections['INIT_SERVICES'] -join ' ').Trim()
    UsbMounts        = $mounts
    GameFolderHints  = $hints
    Manifest         = $manifestObj
  }
}

function Show-AuditReport($Audit) {
  Write-Header (Msg 'auditHeader')
  Write-Info (Msg 'auditArchMem' @($Audit.Arch, $Audit.MemRaw))
  if ($Audit.HasOpkg) {
    Write-Ok (Msg 'opkgOk')
  } else {
    Write-Err (Msg 'opkgErr')
  }

  if ($Audit.HasNginx) {
    $runState = if ($Audit.NginxRunning) { Msg 'nginxRunning' } else { Msg 'nginxStopped' }
    Write-Warn (Msg 'nginxInstalledWarn' @($runState))
  } else {
    Write-Info (Msg 'nginxNotInstalled')
  }

  if ($Audit.NginxConfs.Count -gt 0) {
    Write-Info (Msg 'nginxConfsFound' @(($Audit.NginxConfs -join ', ')))
  }
  if ($Audit.NginxServiceHits.Count -gt 0) {
    Write-Warn (Msg 'nginxServicesWarn')
    $Audit.NginxServiceHits | Select-Object -First 8 | ForEach-Object { Write-Host "   $_" -ForegroundColor DarkYellow }
  }
  if ($Audit.InitServices) {
    Write-Info (Msg 'initServices' @($Audit.InitServices))
  }
  Write-Info (Msg 'portsOccupied' @($Audit.RawPorts))
  Write-Ok (Msg 'portSuggested' @($Audit.SuggestedPort))

  if ($Audit.UsbMounts.Count -gt 0) {
    Write-Info (Msg 'usbMounts')
    foreach ($m in $Audit.UsbMounts) {
      Write-Host (Msg 'usbMountItem' @($m.Path, $m.AvailMb)) -ForegroundColor White
    }
  } else {
    Write-Warn (Msg 'noUsbMounts')
  }

  if ($Audit.GameFolderHints.Count -gt 0) {
    Write-Info (Msg 'gameHints')
    foreach ($h in $Audit.GameFolderHints) {
      Write-Host "   - $h" -ForegroundColor Cyan
    }
  }

  if ($Audit.Manifest) {
    Write-Ok (Msg 'prevInstall' @($Audit.Manifest.port, $Audit.Manifest.webRoot))
  }
}

function Test-YesReply([string]$Reply) {
  if (-not $Reply) { return $false }
  $t = ("$Reply").Trim().ToLowerInvariant()
  $ruYesShort = [string][char]0x0434
  $ruYesFull = ([string][char]0x0434) + ([string][char]0x0430)
  return ($t -eq 'y' -or $t -eq 'yes' -or $t -eq $ruYesShort -or $t -eq $ruYesFull)
}

function Ensure-DistBuilt {
  if (-not $SkipBuild) {
    if (Get-Command npm -ErrorAction SilentlyContinue) {
      Write-Header (Msg 'buildHeader')
      Push-Location $ProjectRoot
      $prevPref = $ErrorActionPreference
      $ErrorActionPreference = 'Continue'
      try {
        if (-not (Test-Path (Join-Path $ProjectRoot 'node_modules'))) {
          Write-Info (Msg 'npmInstall')
          & npm install --no-audit --no-fund
          if ($LASTEXITCODE -ne 0) { throw (Msg 'errNpmInstall') }
        }
        if (Test-Path $DistDir) {
          Write-Info '[AUTO] Cleaning old dist/ before rebuild...'
          Remove-Item -Recurse -Force $DistDir -ErrorAction SilentlyContinue
        }
        & npm run build
        if ($LASTEXITCODE -ne 0) { throw (Msg 'errNpmBuild') }
      } finally {
        $ErrorActionPreference = $prevPref
        Pop-Location
      }
    } else {
      Write-Warn '[WARN] npm not found; using existing dist/ folder.'
    }
  }

  $indexHtmlPath = Join-Path $DistDir 'index.html'
  if (-not (Test-Path $indexHtmlPath)) {
    throw (Msg 'errNoDist' @($DistDir))
  }
  $stamp = (Get-Item $indexHtmlPath).LastWriteTime.ToString('yyyy-MM-dd HH:mm:ss')
  Write-Ok (Msg 'distReady' @("$DistDir ($stamp)"))
}

function Invoke-RetroBoxInstall($Audit, [string]$TargetHost, [int]$Port, [string]$User) {
  if (-not $Audit.HasOpkg) {
    throw (Msg 'errNoOpkg')
  }

  Ensure-DistBuilt

  $chosenPort = if ($WebPort -gt 0) {
    $WebPort
  } elseif ($Audit.Manifest -and $Audit.Manifest.port) {
    [int]$Audit.Manifest.port
  } else {
    $Audit.SuggestedPort
  }
  if ($Audit.OccupiedPorts.Contains($chosenPort) -and (-not $Audit.Manifest -or $Audit.Manifest.port -ne $chosenPort)) {
    Write-Warn "[AUTO] Port $chosenPort is busy; switching to free port $($Audit.SuggestedPort)"
    $chosenPort = $Audit.SuggestedPort
  } else {
    Write-Info "[AUTO] Using port $chosenPort"
  }

  $gamesPath = ("$UsbGamesPath").Trim()

  Write-Header (Msg 'installHeader' @($TargetHost, $chosenPort))
  $installedNginx = $false

  if (-not $Audit.HasNginx) {
    Write-Info (Msg 'installingNginx')
    $null = Invoke-RouterSsh -TargetHost $TargetHost -Port $Port -User $User -ScriptText @'
opkg update && opkg install nginx
'@
    $installedNginx = $true
    Write-Ok (Msg 'nginxInstalledOk')
  } elseif ($Audit.Manifest -and $Audit.Manifest.installedNginx -eq $true) {
    $installedNginx = $true
  }

  $webRoot = '/opt/var/www/retrobox'
  $romsLinkDir = '/opt/var/retrobox-roms'
  $confDir = '/opt/etc/nginx/retrobox.d'
  $mainRetroConf = '/opt/etc/nginx/retrobox-nginx.conf'
  $confFile = "$confDir/retrobox.conf"
  $pidFile = '/opt/var/run/retrobox-nginx.pid'

  $aliasTarget = if ($gamesPath) { $gamesPath.TrimEnd('/') + '/' } else { "$romsLinkDir/" }
  $autoAlias = if ($gamesPath) { '0' } else { '1' }

  $siteConf = @"
# RetroBox 8-Bit isolated vhost (runs independently on port $chosenPort; never touches port 80/443 or Keenetic/HA/Alice)
server {
    listen $chosenPort;
    server_name _;
    charset utf-8;

    root $webRoot;
    index index.html;

    # Never cache SPA entry, Service Worker, or manifest so updates arrive immediately
    location = /index.html {
        add_header Cache-Control "no-store, no-cache, must-revalidate, max-age=0" always;
        add_header Pragma "no-cache" always;
        expires -1;
    }

    location ~* ^/(sw\.js|registerSW\.js|manifest\.webmanifest|workbox-.*\.js)$ {
        add_header Cache-Control "no-store, no-cache, must-revalidate, max-age=0" always;
        add_header Pragma "no-cache" always;
        expires -1;
    }

    location /assets/ {
        add_header Cache-Control "public, max-age=31536000, immutable" always;
        try_files `$uri =404;
    }

    # Bundled RetroArch WASM cores (served locally so games launch without internet)
    location /cores/ {
        add_header Cache-Control "public, max-age=31536000, immutable" always;
        types {
            application/wasm wasm;
            application/javascript js;
        }
        try_files `$uri =404;
    }

    # Static router mode has no Node.js backend: return 404 for /api/* instead of SPA HTML
    location /api/ {
        return 404;
    }

    location / {
        add_header Cache-Control "no-cache" always;
        try_files `$uri `$uri/ /index.html;
    }

    location /roms/ {
        alias __RETROBOX_ALIAS__;
        autoindex on;
        autoindex_exact_size on;
        charset utf-8;
    }
}
"@

  Write-Info (Msg 'creatingConf')
  $b64Conf = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes(($siteConf -replace "`r`n", "`n")))

  $prepareScript = @"
set -e
mkdir -p "$webRoot" "$confDir" "$romsLinkDir" /opt/var/run /opt/var/log/nginx

# Restore untouched backup of nginx.conf if a previous attempt touched it
if [ -f /opt/etc/nginx/nginx.conf.retrobox.bak ]; then
  mv /opt/etc/nginx/nginx.conf.retrobox.bak /opt/etc/nginx/nginx.conf
fi

# Refresh USB drive symlinks inside /opt/var/retrobox-roms (never touches actual USB files)
for l in "$romsLinkDir"/*; do
  [ -L "`$l" ] && rm -f "`$l"
done

SEEN_REALS=""
# First pass: prefer friendly named mounts (not 16-hex/UUID strings and not opkg/boot)
for d in /tmp/mnt/*; do
  [ -d "`$d" ] || continue
  base=`$(basename "`$d")
  case "`$base" in
    opkg|swap|.*) continue ;;
  esac
  if echo "`$base" | grep -qiE '^[0-9a-f]{8,}(-[0-9a-f]{4,}){0,4}$'; then
    continue
  fi
  real=`$(readlink -f "`$d" 2>/dev/null || echo "`$d")
  case "`$SEEN_REALS" in
    *"|`$real|"*) continue ;;
  esac
  SEEN_REALS="`$SEEN_REALS|`$real|"
  ln -sfn "`$d" "$romsLinkDir/`$base"
done

# Second pass: include remaining non-system mounts if not already linked via friendly name
for d in /tmp/mnt/*; do
  [ -d "`$d" ] || continue
  base=`$(basename "`$d")
  case "`$base" in
    opkg|swap|.*) continue ;;
  esac
  real=`$(readlink -f "`$d" 2>/dev/null || echo "`$d")
  case "`$SEEN_REALS" in
    *"|`$real|"*) continue ;;
  esac
  SEEN_REALS="`$SEEN_REALS|`$real|"
  ln -sfn "`$d" "$romsLinkDir/`$base"
done

MIME_LINE=""
[ -f /opt/etc/nginx/mime.types ] && MIME_LINE="    include       /opt/etc/nginx/mime.types;"

cat > "$mainRetroConf" <<NGINXMAIN
user root;
worker_processes 1;
pid $pidFile;
error_log /opt/var/log/nginx/retrobox-error.log warn;
events {
    worker_connections 256;
}
http {
`$MIME_LINE
    default_type  application/octet-stream;
    access_log    off;
    sendfile      on;
    keepalive_timeout 65;
    include $confDir/*.conf;
}
NGINXMAIN

ALIAS_TARGET="$aliasTarget"
if [ "$autoAlias" = "1" ]; then
  PACK_MANIFEST=`$(find /tmp/mnt -maxdepth 5 -type f \( -name retrobox-catalog.json -o -name gamelist.xml \) 2>/dev/null | head -n 1)
  if [ -n "`$PACK_MANIFEST" ]; then
    ALIAS_TARGET=`$(dirname "`$PACK_MANIFEST")/
  fi
fi
echo "`$ALIAS_TARGET" > /tmp/retrobox_alias.txt
echo "$b64Conf" | base64 -d > "$confFile"
sed -i "s|__RETROBOX_ALIAS__|`$ALIAS_TARGET|g" "$confFile"
"@

  $null = Invoke-RouterSsh -TargetHost $TargetHost -Port $Port -User $User -ScriptText $prepareScript

  Write-Info (Msg 'uploadingDist' @($webRoot))
  # IMPORTANT: PowerShell 5.1 pipeline corrupts binary stdout between native commands.
  # Execute tar | ssh through cmd.exe /d /c for clean binary transfer without scp/sftp-server.
  $remoteTarCmd = "rm -rf $webRoot/* && mkdir -p $webRoot && tar -xzf - -C $webRoot"
  $cmdLine = "tar --format=ustar -czf - . | ssh -p $Port -o ConnectTimeout=10 -o StrictHostKeyChecking=accept-new $User@$TargetHost `"$remoteTarCmd`""
  Push-Location $DistDir
  $prevPref = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    & cmd.exe /d /c $cmdLine
    $uploadCode = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $prevPref
    Pop-Location
  }
  if ($uploadCode -ne 0) {
    throw (Msg 'errUpload')
  }
  Write-Ok (Msg 'uploadOk')

  $manifestObj = @{
    app            = 'retrobox-8bit'
    installedAt    = (Get-Date).ToString('o')
    port           = $chosenPort
    webRoot        = $webRoot
    romsPath       = $aliasTarget
    confDir        = $confDir
    mainConf       = $mainRetroConf
    confFile       = $confFile
    pidFile        = $pidFile
    installedNginx = $installedNginx
  }
  $manifestJson = ($manifestObj | ConvertTo-Json -Compress)
  $b64Manifest = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($manifestJson))

  $activateScript = @"
set -e
NGINX_BIN="/opt/sbin/nginx"
[ -x "`$NGINX_BIN" ] || NGINX_BIN="/opt/bin/nginx"

if ! "`$NGINX_BIN" -t -c "$mainRetroConf" >/tmp/retrobox_nginx_test.log 2>&1; then
  echo "NGINX_TEST_FAILED"
  cat /tmp/retrobox_nginx_test.log
  rm -f "$confFile" "$mainRetroConf"
  exit 1
fi

echo "$b64Manifest" | base64 -d > /opt/etc/retrobox-manifest.json
ALIAS_TARGET=`$(cat /tmp/retrobox_alias.txt 2>/dev/null || echo "$aliasTarget")
sed -i "s|\"romsPath\":\"[^\"]*\"|\"romsPath\":\"`$ALIAS_TARGET\"|" /opt/etc/retrobox-manifest.json

cat > /opt/etc/init.d/S81retrobox-nginx <<'INITSCRIPT'
#!/bin/sh
NGINX_BIN="/opt/sbin/nginx"
[ -x "`$NGINX_BIN" ] || NGINX_BIN="/opt/bin/nginx"
CONF="/opt/etc/nginx/retrobox-nginx.conf"
PIDF="/opt/var/run/retrobox-nginx.pid"
is_running() {
  [ -s "`$PIDF" ] && kill -0 "`$(cat "`$PIDF" 2>/dev/null)" 2>/dev/null
}
case "`$1" in
  start)
    if ! is_running; then
      "`$NGINX_BIN" -c "`$CONF"
    fi
    ;;
  stop)
    if is_running; then
      kill "`$(cat "`$PIDF")" 2>/dev/null || true
    fi
    rm -f "`$PIDF"
    ;;
  restart)
    `$0 stop
    sleep 1
    `$0 start
    ;;
esac
INITSCRIPT
chmod +x /opt/etc/init.d/S81retrobox-nginx

if [ -s "$pidFile" ] && kill -0 "`$(cat "$pidFile" 2>/dev/null)" 2>/dev/null; then
  "`$NGINX_BIN" -s reload -c "$mainRetroConf" || /opt/etc/init.d/S81retrobox-nginx restart
else
  /opt/etc/init.d/S81retrobox-nginx start
fi

sleep 1
[ -s "$pidFile" ] && kill -0 "`$(cat "$pidFile" 2>/dev/null)" 2>/dev/null || { echo "NGINX_START_FAILED"; exit 1; }
echo "NGINX_OK"
"@

  $actRes = Invoke-RouterSsh -TargetHost $TargetHost -Port $Port -User $User -ScriptText $activateScript -AllowFailure
  if ($actRes.ExitCode -ne 0 -or $actRes.Output -notmatch 'NGINX_OK') {
    throw (Msg 'errNginxTest' @($actRes.Output))
  }

  # Verify the router is serving the exact newly built index.html bundle hash
  try {
    $localHtml = Get-Content -Raw -Path (Join-Path $DistDir 'index.html')
    $localHash = if ($localHtml -match 'index-([A-Za-z0-9_-]+)\.js') { $matches[1] } else { '' }
    $liveResp = Invoke-WebRequest -Uri "http://${TargetHost}:${chosenPort}/index.html?t=$([DateTimeOffset]::UtcNow.ToUnixTimeSeconds())" -UseBasicParsing -TimeoutSec 5
    $remoteHash = if ($liveResp.Content -match 'index-([A-Za-z0-9_-]+)\.js') { $matches[1] } else { '' }
    if ($localHash -and $remoteHash -and $localHash -eq $remoteHash) {
      Write-Ok "[VERIFY] Live build verified on router (bundle index-$remoteHash.js)"
    } elseif ($remoteHash) {
      Write-Warn "[VERIFY] Hash mismatch! Local=$localHash Remote=$remoteHash"
    }
  } catch {
    Write-Info '[VERIFY] Skipped HTTP hash check (router answered via SSH OK).'
  }

  Write-Header (Msg 'installDoneHeader')
  Write-Ok (Msg 'localUrl' @($TargetHost, $chosenPort))
  Write-Ok (Msg 'romsUrl' @($TargetHost, $chosenPort))
  Write-Info (Msg 'romsAutoMapped')
  Write-Info (Msg 'romsUrlHint')
  Write-Host ''
  Write-Host (Msg 'keendnsTitle') -ForegroundColor Cyan
  Write-Host (Msg 'keendnsStep1') -ForegroundColor White
  Write-Host (Msg 'keendnsStep2') -ForegroundColor White
  Write-Host (Msg 'keendnsSub') -ForegroundColor Yellow
  Write-Host (Msg 'keendnsTarget' @($TargetHost, $chosenPort)) -ForegroundColor Yellow
  Write-Host (Msg 'keendnsStep3') -ForegroundColor White
}

function Invoke-RetroBoxUninstall($Audit, [string]$TargetHost, [int]$Port, [string]$User) {
  Write-Header (Msg 'uninstallHeader' @($TargetHost))

  $otherSitesCount = @($Audit.NginxConfs | Where-Object { $_ -notmatch 'retrobox' -and $_ -notmatch 'nginx\.conf$' }).Count
  $hasOtherNginxUsage = ($otherSitesCount -gt 0) -or ($Audit.NginxServiceHits.Count -gt 0)
  $installedByUs = ($Audit.Manifest -and $Audit.Manifest.installedNginx -eq $true)

  if ($hasOtherNginxUsage) {
    Write-Warn (Msg 'otherNginxWarn')
  }

  $removeNginxPkg = $false
  if ($installedByUs -and -not $hasOtherNginxUsage -and $Audit.HasNginx) {
    if ($Force) {
      $removeNginxPkg = $true
    } else {
      $ans = Read-Host (Msg 'promptRemoveNginx')
      if (Test-YesReply $ans) { $removeNginxPkg = $true }
    }
  }

  if (-not $Force) {
    $confirm = Read-Host (Msg 'promptConfirmUninstall')
    if (-not (Test-YesReply $confirm)) {
      Write-Info (Msg 'uninstallCancelled')
      return
    }
  }

  $uninstallScript = @"
set -e
if [ -x /opt/etc/init.d/S81retrobox-nginx ]; then
  /opt/etc/init.d/S81retrobox-nginx stop 2>/dev/null || true
  rm -f /opt/etc/init.d/S81retrobox-nginx
fi
[ -s /opt/var/run/retrobox-nginx.pid ] && kill "`$(cat /opt/var/run/retrobox-nginx.pid 2>/dev/null)" 2>/dev/null || true
rm -f /opt/var/run/retrobox-nginx.pid

if [ -d /opt/var/retrobox-roms ]; then
  for l in /opt/var/retrobox-roms/*; do
    [ -L "`$l" ] && rm -f "`$l"
  done
  rmdir /opt/var/retrobox-roms 2>/dev/null || true
fi

rm -rf /opt/var/www/retrobox
rm -f /opt/etc/nginx/retrobox.d/retrobox.conf /opt/etc/nginx/retrobox-nginx.conf
rmdir /opt/etc/nginx/retrobox.d 2>/dev/null || true

MAIN_CONF="/opt/etc/nginx/nginx.conf"
if [ -f /opt/etc/nginx/nginx.conf.retrobox.bak ]; then
  mv /opt/etc/nginx/nginx.conf.retrobox.bak "`$MAIN_CONF"
elif [ -f "`$MAIN_CONF" ] && grep -q "retrobox.d/\*.conf" "`$MAIN_CONF"; then
  grep -v "retrobox.d/\*.conf" "`$MAIN_CONF" > "`$MAIN_CONF.tmp" && mv "`$MAIN_CONF.tmp" "`$MAIN_CONF"
fi
rm -f /opt/etc/retrobox-manifest.json

if [ "$removeNginxPkg" = "True" ]; then
  /opt/etc/init.d/S80nginx stop 2>/dev/null || true
  opkg remove nginx || true
fi
echo "UNINSTALL_OK"
"@

  $res = Invoke-RouterSsh -TargetHost $TargetHost -Port $Port -User $User -ScriptText $uninstallScript
  if ($res.Output -match 'UNINSTALL_OK') {
    Write-Ok (Msg 'uninstallOk')
    Write-Info (Msg 'uninstallKeendns')
  } else {
    Write-Warn (Msg 'uninstallResult' @($res.Output))
  }
}

# === Main entry (zero-prompt automatic mode by default) ===
Assert-WinTools

Write-Header (Msg 'mainHeader')
if (-not $RouterIp) { $RouterIp = '192.168.1.1' }
if ($SshPort -le 0) { $SshPort = 222 }
if (-not $Action) { $Action = 'install' }

Write-Info "[AUTO] Target: $SshUser@${RouterIp}:${SshPort} | Action: $Action"
Write-Info (Msg 'connectingAudit' @($SshUser, $RouterIp, $SshPort))
Write-Info (Msg 'passwordHint')

$SshPort = Resolve-SshPort -TargetHost $RouterIp -Port $SshPort
$audit = Get-RouterAudit -TargetHost $RouterIp -Port $SshPort -User $SshUser
Show-AuditReport -Audit $audit

switch ($Action) {
  'audit'     { Write-Ok (Msg 'auditDone') }
  'install'   { Invoke-RetroBoxInstall -Audit $audit -TargetHost $RouterIp -Port $SshPort -User $SshUser }
  'uninstall' { Invoke-RetroBoxUninstall -Audit $audit -TargetHost $RouterIp -Port $SshPort -User $SshUser }
}
