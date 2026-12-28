"""Which areas can be drawn over which quantity.

Core's derived products write areas above or below thresholds as Shapes, in a
collection of their own (core's ADR 0067). Nothing on that collection says what
it outlines; the product does, and core answers for it
(``products.shapes_made_from``). An operator names the areas of a source they
want offered (:class:`~.models.AreaSet`); this module pairs each with the
variable it was made from, and so with the quantity bound to that variable.
"""

from georiva.core.models import Collection
from georiva.organisations.ownership import scope_rows
from georiva.processing import products

from .models import AreaSet


def sources_of_areas(collection):
    """The areas made from ``collection``: the variable each is made from, by the areas' own variable's pk."""
    return {made.variable.pk: made.source_variable for made in products.shapes_made_from(collection)}


def areas_by_variable(request):
    """The area sets ``request`` may be served, described for the web, by (source pk, variable made from).

    The areas' collection has a visibility of its own: a private one is absent
    for a visitor who may see the model and not its areas. A set whose product
    is gone, or no longer reads this source, is absent too.
    """
    visible = Collection.objects.visible_to(request)
    sets = scope_rows(
        request,
        AreaSet.objects.filter(
            source__collection__in=visible, variable__collection__in=visible, variable__is_active=True
        ),
    ).select_related("source__collection__catalog__organisation", "variable__collection__catalog")
    made_from = {}
    described = {}
    for area_set in sets.order_by("source_id", "sort_order", "pk"):
        source = area_set.source
        if source.pk not in made_from:
            made_from[source.pk] = sources_of_areas(source.collection)
        source_variable = made_from[source.pk].get(area_set.variable_id)
        if source_variable is None:
            continue
        described.setdefault((source.pk, source_variable.pk), []).append(
            {
                "name": area_set.name,
                "catalog": area_set.variable.collection.catalog.slug,
                "collection": area_set.variable.collection.slug,
                "variable": area_set.variable.slug,
            }
        )
    return described
