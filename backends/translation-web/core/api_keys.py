from django.contrib import admin
from django.shortcuts import redirect, render
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_http_methods

from .api import MATCHER_GUIDE, MODULE_SOURCE, SYSTEM_OVERVIEW
from .models import TranslationAPIKey, new_key_nonce


@never_cache
@require_http_methods(["GET", "POST"])
def manage_key(request):
    key, _ = TranslationAPIKey.objects.get_or_create(owner=request.user)
    if request.method == "POST":
        TranslationAPIKey.objects.filter(owner=request.user, nonce=request.POST.get("version")).update(nonce=new_key_nonce())
        return redirect("translation-api-key")
    return render(request, "admin/translation_api_keys.html", {
        **admin.site.each_context(request), "title": "API key", "key": key,
        "overview": SYSTEM_OVERVIEW, "module_source": MODULE_SOURCE, "matcher_guide": MATCHER_GUIDE,
    })
