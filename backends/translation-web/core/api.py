import re
from typing import Annotated

from django.contrib.admin.models import ADDITION, CHANGE, DELETION, LogEntry
from django.contrib.contenttypes.models import ContentType
from django.core.exceptions import ValidationError
from django.db import IntegrityError, connection, transaction
from django.shortcuts import get_object_or_404
from django.urls import reverse
from django.utils.crypto import constant_time_compare
from ninja import Body, Field, NinjaAPI, Schema
from ninja.errors import HttpError
from ninja.security import HttpBearer
from pydantic import ConfigDict
from typing_extensions import TypedDict

from .models import Matcher, TranslationAPIKey
from .views import _to_dict, publish_translation_file


MODULE_SOURCE = "https://github.com/refracta/dcss-webtiles-extension-module/tree/main/modules/translation-module"
MATCHER_GUIDE = "https://docs.google.com/document/d/1AFNN3L139L3U9cMPNpFOViutlpaJ2rCdiJtkJ0g2ykY/edit"
SYSTEM_OVERVIEW = (
    "DCSS Translation stores translation rules called matchers for Dungeon Crawl Stone Soup WebTiles. "
    "When a game or spectator session starts with translation enabled, DWEM’s TranslationModule loads "
    "the published matchers and translates incoming game messages in the browser."
)


class TranslationKey(HttpBearer):
    def authenticate(self, request, token):
        parts = re.fullmatch(r"dct_([1-9][0-9]{0,17})\.([a-f0-9]{64})", token)
        if parts:
            key = TranslationAPIKey.objects.select_related("owner").filter(owner_id=int(parts[1]), owner__is_active=True, owner__is_staff=True).first()
            if key and constant_time_compare(key.token, token):
                return key.owner


api = NinjaAPI(
    title="DCSS Translation API", version="1.0.0", urls_namespace="translation-api",
    description=(
        f"{SYSTEM_OVERVIEW}\n\n"
        "A matcher's category selects the text to translate. For example, `menu@items[].text` selects "
        "the text of each menu entry. The matcher tests that text against `raw` or `regex` and uses "
        "the replacement for the configured language (`replaceValue.ko` for `translation_language = ko`). "
        f"[Matcher authoring guide (Korean)]({MATCHER_GUIDE})\n\n"
        "Saving or deleting a matcher automatically updates the default translation file at `/build/latest.json`. "
        "Use `POST /api/v1/builds/` when you also want a dated snapshot.\n\n"
        "Use the API key from the DCSS Translation admin menu as a Bearer token. "
        "Keys inherit the owner's current Django permissions. Rotating a key invalidates the previous one immediately."
    ),
    openapi_extra={"externalDocs": {"description": "TranslationModule source on GitHub", "url": MODULE_SOURCE}},
    auth=TranslationKey(),
)


class Discovery(Schema):
    description: str
    translationModule: str
    matcherGuide: str
    latestBuild: str
    openapi: str
    docs: str
    apiKey: str
    matchers: str
    generate: str


@api.get("/", auth=None, response=Discovery, operation_id="discoverTranslationApi", tags=["Discovery"])
def discover(request):
    """Find API operations, their schemas and the personal key page."""
    return {"description": SYSTEM_OVERVIEW, "translationModule": MODULE_SOURCE, "matcherGuide": MATCHER_GUIDE,
            "latestBuild": reverse("serve-build", args=["latest.json"]),
            "openapi": reverse("translation-api:openapi-json"), "docs": reverse("translation-api:openapi-view"),
            "apiKey": reverse("translation-api-key"), "matchers": reverse("translation-api:list_matchers"),
            "generate": reverse("translation-api:generate")}


class StrictSchema(Schema):
    model_config = ConfigDict(extra="forbid")


Text = Annotated[str, Field(min_length=1)]
Category = Annotated[str, Field(min_length=1, max_length=255)]
Replacements = Annotated[dict[Text, str], Field(min_length=1)]
Priority = Annotated[int, Field(ge=-2147483648, le=2147483647, strict=True)]
Groups = list[Text | list[Text] | None]


class RegexPattern(StrictSchema):
    pattern: Text
    flags: Annotated[str, Field(max_length=20)] = ""


class MatcherFields(StrictSchema):
    category: Category = Field(examples=['ui-push[type="describe-item"]@title'])
    replaceValue: Replacements = Field(description="Language codes mapped to replacement strings.", examples=[{"ko": "주문"}])
    priority: Priority = 0
    ignorePartTranslated: bool = False
    memo: str = ""


class RawMatcher(MatcherFields):
    model_config = ConfigDict(json_schema_extra={"examples": [{
        "category": 'menu[title.text="<white>Lookup information about:"]@items[].text',
        "raw": " s - Spell", "replaceValue": {"ko": " s - 주문"},
    }]})
    raw: Text = Field(description="Exact source text, including whitespace and colour tags.", examples=["Spell"])


class RegexMatcher(MatcherFields):
    model_config = ConfigDict(json_schema_extra={"examples": [{
        "category": 'ui-push[type="describe-item"]@title', "regex": "^(.+)[.]$",
        "groups": [["etc-item-bases", "items"]], "replaceValue": {"ko": "$1."},
        "ignorePartTranslated": True,
    }]})
    regex: Text | RegexPattern = Field(description="JavaScript regular expression, optionally with flags.", examples=[{"pattern": "^(.+)$", "flags": "i"}])
    groups: Groups = Field(default_factory=list, description="Translation categories for each capture group.")


class StoredRawMatcher(RawMatcher):
    id: int
    groups: Groups = Field(default_factory=list, description="Legacy raw matchers may retain unused groups.")


class StoredRegexMatcher(RegexMatcher):
    id: int


MatcherInput = RawMatcher | RegexMatcher
MatcherOutput = StoredRawMatcher | StoredRegexMatcher


class MatcherPatch(TypedDict, total=False):
    __pydantic_config__ = ConfigDict(extra="forbid")
    category: Category
    replaceValue: Replacements
    priority: Priority
    ignorePartTranslated: bool
    memo: str
    raw: Text
    regex: Text | RegexPattern
    groups: Groups


class MatcherPage(Schema):
    items: list[MatcherOutput]
    nextAfter: int | None = Field(description="Pass as after for the next page; null marks the last page.")


class BuildFiles(Schema):
    latest: str
    snapshot: str


class Error(Schema):
    detail: str


class InvalidInput(Schema):
    detail: list[dict] | str


errors = {401: Error, 403: Error}
write_errors = {**errors, 400: Error, 409: Error, 422: InvalidInput}


def require_permission(request, action):
    if not request.auth.has_perm(f"core.{action}_matcher"):
        raise HttpError(403, f"Missing permission: core.{action}_matcher")


def representation(matcher):
    return {**_to_dict(matcher), "memo": matcher.memo}


@api.get("/v1/matchers/", response={200: MatcherPage, **errors, 422: InvalidInput}, operation_id="listMatchers", tags=["Matchers"])
def list_matchers(request, category: str | None = None, raw: str | None = None, after: Annotated[int, Field(ge=0)] = 0,
                  limit: Annotated[int, Field(ge=1, le=100)] = 50):
    """Find matchers by exact category and/or raw source. Results are ordered by ID. Requires core.view_matcher."""
    require_permission(request, "view")
    qs = Matcher.objects.filter(pk__gt=after).order_by("pk")
    if category is not None:
        qs = qs.filter(category=category)
    if raw is not None:
        qs = qs.filter(raw=raw)
    rows = list(qs[:limit + 1])
    return {"items": [representation(row) for row in rows[:limit]], "nextAfter": rows[limit-1].pk if len(rows) > limit else None}


@api.get("/v1/matchers/{matcher_id}/", response={200: MatcherOutput, **errors, 404: Error, 422: InvalidInput}, operation_id="getMatcher", tags=["Matchers"])
def get_matcher(request, matcher_id: int):
    """Read a matcher by ID. Requires core.view_matcher."""
    require_permission(request, "view")
    return representation(get_object_or_404(Matcher, pk=matcher_id))


def log_action(user, matcher, action):
    LogEntry.objects.log_action(user.pk, ContentType.objects.get_for_model(Matcher).pk,
                                matcher.pk, str(matcher)[:200], action, "Translation API")


def save_matcher(user, matcher, fields, action):
    regex = fields.get("regex", "")
    matcher.category = fields["category"]
    matcher.replace_value = fields["replaceValue"]
    matcher.raw = fields.get("raw", "")
    matcher.regexp_source = regex if isinstance(regex, str) else regex["pattern"]
    matcher.regexp_flag = regex.get("flags", "") if isinstance(regex, dict) else ""
    matcher.groups = fields.get("groups", [])
    matcher.priority = fields.get("priority", 0)
    matcher.ignore_part_translated = fields.get("ignorePartTranslated", False)
    matcher.memo = fields.get("memo", "")
    matcher._actor = user.get_username()
    # Match the admin's newline normalization before checking uniqueness.
    matcher.raw = matcher._normalize_newlines(matcher.raw)
    matcher.regexp_source = matcher._normalize_newlines(matcher.regexp_source)
    try:
        matcher.full_clean(validate_constraints=False)
    except ValidationError as exc:
        raise HttpError(422, "; ".join(exc.messages)) from exc
    # MySQL cannot create the model's conditional unique indexes. Serialize API
    # pattern checks there so concurrent submissions cannot insert the same rule.
    if not connection.features.supports_partial_indexes:
        ContentType.objects.select_for_update().get(app_label=Matcher._meta.app_label, model=Matcher._meta.model_name)
    try:
        matcher.validate_constraints()
        matcher.save()
    except (ValidationError, IntegrityError) as exc:
        raise HttpError(409, "A matcher with this category and pattern already exists.") from exc
    log_action(user, matcher, action)
    return representation(matcher)


@api.post("/v1/matchers/", response={201: MatcherOutput, **write_errors}, operation_id="createMatcher", tags=["Matchers"])
def create_matcher(request, payload: MatcherInput):
    """Create a raw or regex matcher. Requires core.add_matcher. Duplicate category/pattern returns 409."""
    require_permission(request, "add")
    with transaction.atomic():
        result = save_matcher(request.auth, Matcher(), payload.model_dump(), ADDITION)
    return 201, result


@api.patch("/v1/matchers/{matcher_id}/", response={200: MatcherOutput, **write_errors, 404: Error}, operation_id="updateMatcher", tags=["Matchers"])
def update_matcher(request, matcher_id: int, payload: Body[MatcherPatch]):
    """Update supplied fields. replaceValue replaces the entire language map. Supplying raw or regex switches the pattern type. Requires core.change_matcher."""
    require_permission(request, "change")
    if not payload or ("raw" in payload and "regex" in payload):
        raise HttpError(422, "Supply at least one field and at most one of raw and regex.")
    with transaction.atomic():
        matcher = get_object_or_404(Matcher.objects.select_for_update(), pk=matcher_id)
        fields = representation(matcher)
        if "regex" in payload:
            fields.pop("raw", None)
        if "raw" in payload:
            fields.pop("regex", None)
            fields.pop("groups", None)
        fields.update(payload)
        if "raw" in fields and payload.get("groups"):
            raise HttpError(422, "Capture groups require a regex matcher.")
        if isinstance(fields.get("regex"), RegexPattern):
            fields["regex"] = fields["regex"].model_dump()
        return save_matcher(request.auth, matcher, fields, CHANGE)


@api.delete("/v1/matchers/{matcher_id}/", response={204: None, **errors, 404: Error, 422: InvalidInput}, operation_id="deleteMatcher", tags=["Matchers"])
def delete_matcher(request, matcher_id: int):
    """Delete a matcher by ID. Requires core.delete_matcher."""
    require_permission(request, "delete")
    with transaction.atomic():
        matcher = get_object_or_404(Matcher.objects.select_for_update(), pk=matcher_id)
        matcher._actor = request.auth.get_username()
        log_action(request.auth, matcher, DELETION)
        matcher.delete()
    return 204, None


@api.post("/v1/builds/", response={201: BuildFiles, **errors}, operation_id="generateTranslationFile", tags=["Builds"])
def generate(request):
    """Generate the latest translation file and a dated snapshot, as in the admin menu. Requires core.view_matcher."""
    require_permission(request, "view")
    snapshot = publish_translation_file(snapshot=True)
    return 201, {"latest": reverse("serve-build", args=["latest.json"]), "snapshot": reverse("serve-build", args=[snapshot])}
