"""8-archetype Turkish-verified comic font resolver combining visual style & LLM hints."""

from __future__ import annotations

from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

from PIL import ImageFont

from wbtoon_ai.schemas import TextStyleAttributes

TURKISH_SAMPLE_CHARS = "ğĞüÜşŞıİöÖçÇ"

_FONTS_DIR = Path(__file__).resolve().parent.parent / "fonts"

_ARCHETYPE_PREFERENCES: dict[str, tuple[str, ...]] = {
    "dialogue_sans": ("BalsamiqSans-Bold.ttf", "BalsamiqSans-Regular.ttf", "Nunito-Bold.ttf", "segoeui.ttf", "DejaVuSans.ttf"),
    "shout_action": ("Rubik-Black.ttf", "Anton-Regular.ttf", "Kanit-Black.ttf", "BalsamiqSans-Bold.ttf", "segoeuib.ttf", "DejaVuSans-Bold.ttf"),
    "thought_italic": ("PatrickHand-Regular.ttf", "ShantellSans-Medium.ttf", "Nunito-Italic.ttf", "Caveat-Bold.ttf", "segoeuii.ttf", "DejaVuSans-Oblique.ttf"),
    "handwritten_casual": ("PatrickHand-Regular.ttf", "ShantellSans-Medium.ttf", "Caveat-Bold.ttf", "segoeui.ttf"),
    "narration_serif": ("BalsamiqSans-Bold.ttf", "CrimsonPro-SemiBold.ttf", "georgia.ttf", "DejaVuSerif.ttf"),
    "system_ui": ("ChakraPetch-Bold.ttf", "ChakraPetch-SemiBold.ttf", "consola.ttf", "DejaVuSansMono.ttf"),
    "horror_demonic": ("Underdog-Regular.ttf", "Rubik-Black.ttf", "Kanit-Black.ttf", "BalsamiqSans-Bold.ttf"),
    "sfx_brush": ("Anton-Regular.ttf", "Kanit-Black.ttf", "Rubik-Black.ttf", "ShantellSans-Medium.ttf"),
}

_HINT_TO_ARCHETYPE: dict[str, str] = {
    "normal": "dialogue_sans",
    "dialogue": "dialogue_sans",
    "shout": "shout_action",
    "scream": "shout_action",
    "whisper": "thought_italic",
    "thought": "thought_italic",
    "system": "system_ui",
    "status": "system_ui",
    "narration": "narration_serif",
    "handwritten": "handwritten_casual",
    "demonic": "horror_demonic",
    "horror": "horror_demonic",
    "sfx": "sfx_brush",
}

_SYSTEM_FONT_ROOTS = (
    Path("C:/Windows/Fonts"),
    Path("/usr/share/fonts/truetype/dejavu"),
    Path("/usr/share/fonts/truetype/liberation"),
    Path("/usr/share/fonts/truetype/noto"),
)


_WEIGHT_TO_AXIS: dict[str, int] = {
    "light": 330,
    "regular": 580,
    "bold": 750,
    "black": 900,
}


@dataclass(frozen=True)
class ResolvedFontChoice:
    """Resolved Turkish-safe font file and synthetic bold/italic hints."""

    archetype: str
    font_path: Path | None
    synthetic_bold: bool
    synthetic_italic: bool
    variation_weight: int | None = None


def apply_font_variation(
    font: ImageFont.FreeTypeFont | ImageFont.ImageFont,
    weight_value: int | None,
    archetype: str = "",
) -> None:
    """Apply FreeType variable-font axes (Weight/Informality) when supported."""
    if weight_value is None:
        return
    get_axes = getattr(font, "get_variation_axes", None)
    set_axes = getattr(font, "set_variation_by_axes", None)
    if not callable(get_axes) or not callable(set_axes):
        return
    try:
        axes = get_axes()
    except (OSError, ValueError, AttributeError):
        return
    if not axes:
        return

    axis_values: list[float] = []
    for ax in axes:
        raw_name = ax.get("name", b"")
        name = raw_name.decode("utf-8", errors="ignore").lower() if isinstance(raw_name, bytes) else str(raw_name).lower()
        lo = float(ax["minimum"])
        hi = float(ax["maximum"])
        default = float(ax["default"])
        if "weight" in name or name == "wght":
            axis_values.append(max(lo, min(hi, float(weight_value))))
        elif "informality" in name and archetype == "sfx_brush":
            axis_values.append(max(lo, min(hi, 35.0)))
        else:
            axis_values.append(default)

    try:
        set_axes(axis_values)
    except (OSError, ValueError, AttributeError):
        return


@lru_cache(maxsize=64)
def font_supports_turkish(font_path: str) -> bool:
    """Return True if the font file contains distinct glyphs for all Turkish characters."""
    try:
        font = ImageFont.truetype(font_path, 20)
        missing = bytes(font.getmask("\ufffe"))
        return all(bytes(font.getmask(ch)) and bytes(font.getmask(ch)) != missing for ch in TURKISH_SAMPLE_CHARS)
    except OSError:
        return False


def _locate_font_file(filename: str) -> Path | None:
    bundled = _FONTS_DIR / filename
    if bundled.is_file() and font_supports_turkish(str(bundled)):
        return bundled
    for root in _SYSTEM_FONT_ROOTS:
        candidate = root / filename
        if candidate.is_file() and font_supports_turkish(str(candidate)):
            return candidate
    return None


class FontMatcher:
    """Maps visual style attributes + optional LLM style_hint to verified Turkish comic fonts."""

    def __init__(self, custom_font_path: Path | None = None) -> None:
        self.custom_font_path = custom_font_path

    def resolve(
        self,
        style: TextStyleAttributes,
        style_hint: str | None = None,
    ) -> ResolvedFontChoice:
        archetype = style.style_archetype or "dialogue_sans"
        if style_hint:
            mapped = _HINT_TO_ARCHETYPE.get(style_hint.strip().lower())
            if mapped:
                if style.style_explicit:
                    if style.container_type == "system_window":
                        archetype = "system_ui"
                    elif style.container_type == "free_text_or_sfx" and (
                        style.font_weight in ("bold", "black") or style.stroke_width_px >= 3
                    ):
                        archetype = "sfx_brush"
                    elif style.container_type == "speech_bubble" and style.font_weight in ("light", "regular") and mapped == "shout_action":
                        archetype = "dialogue_sans"
                    else:
                        archetype = mapped
                else:
                    archetype = mapped

        if style.font_weight in ("bold", "black") and archetype == "dialogue_sans":
            archetype = "shout_action"
        if style.font_weight in ("bold", "black") and archetype == "system_ui":
            prefs = ("ChakraPetch-Bold.ttf", *_ARCHETYPE_PREFERENCES["system_ui"])
        else:
            prefs = _ARCHETYPE_PREFERENCES.get(archetype, _ARCHETYPE_PREFERENCES["dialogue_sans"])

        if self.custom_font_path and self.custom_font_path.is_file() and font_supports_turkish(str(self.custom_font_path)):
            chosen_path: Path | None = self.custom_font_path
        else:
            chosen_path = None
            for fname in prefs:
                chosen_path = _locate_font_file(fname)
                if chosen_path is not None:
                    break
            if chosen_path is None:
                for fallback in ("BalsamiqSans-Regular.ttf", "segoeui.ttf", "arial.ttf", "DejaVuSans.ttf"):
                    chosen_path = _locate_font_file(fallback)
                    if chosen_path is not None:
                        break

        variation_weight = _WEIGHT_TO_AXIS.get(style.font_weight, 580)

        name_lower = chosen_path.name.lower() if chosen_path else ""
        has_native_bold = any(tag in name_lower for tag in ("bold", "black", "semibold", "segoeuib", "anton"))
        has_var_weight = False
        if chosen_path is not None:
            try:
                ft = ImageFont.truetype(str(chosen_path), 20)
                sub = str(ft.getname()[1]).lower()
                if any(tag in sub for tag in ("bold", "black", "semibold")):
                    has_native_bold = True
                axes = ft.get_variation_axes()
                if any("weight" in (a.get("name", b"").decode("utf-8", "ignore").lower() if isinstance(a.get("name"), bytes) else str(a.get("name", "")).lower()) for a in axes):
                    has_var_weight = True
            except (OSError, ValueError, AttributeError):
                pass
        if has_var_weight and style.font_weight in ("bold", "black"):
            has_native_bold = True

        has_native_italic = any(tag in name_lower for tag in ("italic", "oblique", "segoeuii"))

        return ResolvedFontChoice(
            archetype=archetype,
            font_path=chosen_path,
            synthetic_bold=style.font_weight in ("bold", "black") and not has_native_bold,
            synthetic_italic=style.is_italic and not has_native_italic,
            variation_weight=variation_weight,
        )
