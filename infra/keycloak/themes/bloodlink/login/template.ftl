<#--
  BloodLink page layout for every Keycloak screen (login, sign-up, reset, verify email, errors).
  Brand panel on the left (hidden on small screens), form card on the right.
  Pages that set `blTab` ("login" or "register") show the two tabs of the first web version.
-->
<#macro registrationLayout bodyClass="" displayInfo=false displayMessage=true displayRequiredFields=false>
<#assign siteUrl = properties.blSiteUrl!"http://localhost:5173">
<#assign tab = blTab!"">
<!DOCTYPE html>
<html class="${properties.kcHtmlClass!}"<#if realm.internationalizationEnabled> lang="${locale.currentLanguageTag}" dir="${(locale.rtl)?then('rtl','ltr')}"</#if>>
<head>
    <meta charset="utf-8">
    <meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
    <meta name="robots" content="noindex, nofollow">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="theme-color" content="#DC2626">
    <title>${msg("loginTitle",(realm.displayName!'BloodLink'))}</title>
    <link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><path fill='%23DC2626' d='M12 2C8 7 5 10.5 5 14a7 7 0 0 0 14 0c0-3.5-3-7-7-12z'/></svg>" />
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Instrument+Sans:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@600;700;800&family=Red+Hat+Mono:wght@500;600;700&family=Noto+Sans+Arabic:wght@400;500;600;700;800&display=swap" />
    <#if properties.styles?has_content>
        <#list properties.styles?split(' ') as style>
            <link href="${url.resourcesPath}/${style}" rel="stylesheet" />
        </#list>
    </#if>
    <#if properties.scripts?has_content>
        <#list properties.scripts?split(' ') as script>
            <script src="${url.resourcesPath}/${script}" type="text/javascript"></script>
        </#list>
    </#if>
    <script type="importmap">
        { "imports": { "rfc4648": "${url.resourcesCommonPath}/vendor/rfc4648/rfc4648.js" } }
    </script>
    <#if scripts??>
        <#list scripts as script>
            <script src="${script}" type="text/javascript"></script>
        </#list>
    </#if>
    <script type="module">
        import { startSessionPolling } from "${url.resourcesPath}/js/authChecker.js";
        startSessionPolling("${url.ssoLoginInOtherTabsUrl?no_esc}");
    </script>
</head>

<body class="${properties.kcBodyClass!} ${bodyClass}">
<div class="bl-shell">

    <aside class="bl-brand" aria-hidden="true">
        <a class="bl-logo bl-logo-light" href="${siteUrl}" tabindex="-1">
            <span class="bl-logo-mark"><span class="bl-drop"></span></span>
            <span class="bl-logo-text">BloodLink</span>
        </a>
        <div class="bl-brand-body">
            <div class="bl-kicker">${msg("blKicker")}</div>
            <h2 class="bl-brand-title">${msg("blBrandTitle")}</h2>
            <p class="bl-brand-text">${msg("blBrandText")}</p>
            <ul class="bl-trust">
                <li><span class="bl-icon bl-icon-check"></span>${msg("blTrust1")}</li>
                <li><span class="bl-icon bl-icon-lock"></span>${msg("blTrust2")}</li>
                <li><span class="bl-icon bl-icon-pin"></span>${msg("blTrust3")}</li>
            </ul>
        </div>
        <div class="bl-brand-stats">
            <div><strong>${msg("blStat1Value")}</strong><span>${msg("blStat1")}</span></div>
            <div><strong>${msg("blStat2Value")}</strong><span>${msg("blStat2")}</span></div>
        </div>
    </aside>

    <main class="bl-main">
        <div class="bl-topbar">
            <a class="bl-logo bl-logo-mobile" href="${siteUrl}">
                <span class="bl-logo-mark"><span class="bl-drop"></span></span>
                <span class="bl-logo-text">BloodLink</span>
            </a>
            <a class="bl-back" href="${siteUrl}"><span class="bl-icon bl-icon-back"></span>${msg("blBack")}</a>
            <#if realm.internationalizationEnabled && locale.supported?size gt 1>
                <nav class="bl-locales" aria-label="${msg("languages")}">
                    <#list locale.supported as l>
                        <a href="${l.url}" class="bl-locale<#if l.languageTag == locale.currentLanguageTag> bl-locale-active</#if>" lang="${l.languageTag}"><#if l.languageTag == "fr">Français<#elseif l.languageTag == "ar">العربية<#elseif l.languageTag == "en">English<#else>${l.label}</#if></a>
                    </#list>
                </nav>
            </#if>
        </div>

        <div class="bl-card">
            <#if tab?has_content && realm.password && realm.registrationAllowed && !registrationDisabled??>
                <div class="bl-tabs" role="tablist">
                    <a role="tab" href="${url.loginUrl}" class="bl-tab<#if tab == 'login'> bl-tab-active</#if>" aria-selected="${(tab == 'login')?c}">${msg("blTabLogin")}</a>
                    <a role="tab" href="${url.registrationUrl}" class="bl-tab<#if tab == 'register'> bl-tab-active</#if>" aria-selected="${(tab == 'register')?c}">${msg("blTabRegister")}</a>
                </div>
            </#if>

            <header class="bl-card-header">
                <#if !(auth?has_content && auth.showUsername() && !auth.showResetCredentials())>
                    <h1 id="kc-page-title" class="bl-title"><#nested "header"></h1>
                <#else>
                    <#nested "show-username">
                    <div id="kc-username" class="bl-username">
                        <span class="bl-icon bl-icon-user"></span>
                        <label id="kc-attempted-username">${auth.attemptedUsername}</label>
                        <a id="reset-login" href="${url.loginRestartFlowUrl}" aria-label="${msg("restartLoginTooltip")}">${msg("restartLoginTooltip")}</a>
                    </div>
                </#if>
                <#if tab == 'login'><p class="bl-subtitle">${msg("blSubtitleLogin")}</p></#if>
                <#if tab == 'register'><p class="bl-subtitle">${msg("blSubtitleRegister")}</p></#if>
                <#if displayRequiredFields><p class="bl-required-note"><span class="required">*</span> ${msg("requiredFields")}</p></#if>
            </header>

            <#-- App-initiated actions should not see warning messages about the need to complete the action during login. -->
            <#if displayMessage && message?has_content && (message.type != 'warning' || !isAppInitiatedAction??)>
                <div class="${properties.kcAlertClass!} bl-alert-${message.type}" role="alert">
                    <span class="bl-icon bl-icon-${message.type}" aria-hidden="true"></span>
                    <span class="${properties.kcAlertTitleClass!}">${kcSanitize(message.summary)?no_esc}</span>
                </div>
            </#if>

            <#nested "form">

            <#if auth?has_content && auth.showTryAnotherWayLink()>
                <form id="kc-select-try-another-way-form" action="${url.loginAction}" method="post" class="bl-another-way">
                    <input type="hidden" name="tryAnotherWay" value="on"/>
                    <a href="#" id="try-another-way" onclick="document.forms['kc-select-try-another-way-form'].requestSubmit();return false;">${msg("doTryAnotherWay")}</a>
                </form>
            </#if>

            <#nested "socialProviders">

            <#if displayInfo>
                <div id="kc-info" class="${properties.kcSignUpClass!}">
                    <div id="kc-info-wrapper" class="${properties.kcInfoAreaWrapperClass!}">
                        <#nested "info">
                    </div>
                </div>
            </#if>
        </div>

        <p class="bl-legal">${msg("blLegal")}</p>
    </main>
</div>
</body>
</html>
</#macro>
