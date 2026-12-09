"""Where the map opens: a centre and zoom, or a box the viewer fits.

The operator says it one of three ways (:class:`OpeningView`): a centre and
zoom, one or more countries, or a box typed in by hand. The viewer is told only
the first or a box — ``{"center", "zoom"}`` or ``{"bounds": [W, S, E, N]}`` —
so countries are turned into their box here, and the bundle never learns what
a country is.

A country's box is GADM's, from ``django-countries-geoextent``. Several
countries open on the one box that covers them all, which is how a regional
centre opens on its member states. A country whose territory crosses the
antimeridian (Fiji, Russia, the United States) has a box from about -180 to
180: it opens on a world view, which is wide rather than wrong, so it is left
as it is.
"""

from django.db import models
from django_countries import countries as all_countries
from django_countries_geoextent.countries import get_country_extent


class OpeningView(models.TextChoices):
    POINT = "point", "Centre and zoom"
    COUNTRIES = "countries", "Countries"
    BOUNDS = "bounds", "Custom bounds"


#: The four box fields, in the order the viewer reads them: west, south, east, north.
BOUNDS_FIELDS = ("opening_west", "opening_south", "opening_east", "opening_north")


def country_box(code):
    """``[W, S, E, N]`` for an ISO alpha-2 code, or None when GADM has no box for it."""
    alpha3 = all_countries.alpha3(code)
    box = get_country_extent(alpha3) if alpha3 else None
    return [float(edge) for edge in box] if box else None


def boxed_countries():
    """``(code, name)`` for every country with a box, in django-countries' order: the ones a chooser may offer."""
    return [(code, name) for code, name in all_countries if country_box(code) is not None]


def covering(boxes):
    """The one box that covers every box in ``boxes``."""
    wests, souths, easts, norths = zip(*boxes, strict=True)
    return [min(wests), min(souths), max(easts), max(norths)]


def describe_opening_view(settings):
    """What the viewer opens on, as ``default_view`` carries it.

    The settings were checked when they were saved, so a country without a box
    or a missing edge is not expected here. Should one turn up anyway (a row
    written past the form, or a country GADM later drops), the map opens on
    the centre and zoom rather than not at all.
    """
    if settings.opening_view == OpeningView.COUNTRIES:
        boxes = [box for box in (country_box(country.code) for country in settings.opening_countries) if box]
        if boxes:
            return {"bounds": covering(boxes)}
    elif settings.opening_view == OpeningView.BOUNDS:
        edges = [getattr(settings, field) for field in BOUNDS_FIELDS]
        if None not in edges:
            return {"bounds": edges}
    return {"center": [settings.default_longitude, settings.default_latitude], "zoom": settings.default_zoom}
