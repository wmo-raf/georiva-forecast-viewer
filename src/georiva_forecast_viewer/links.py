"""Where the viewer shows a Variable: its App links (core ADR 0063).

Core's dataset page asks every app where it shows the Variable on screen, and
offers the answers as "View in app". The viewer answers from its bindings, and
only those its catalogue would serve the same request (:func:`visible_bindings`),
so the button and the viewer cannot disagree.

A scalar binding opens its model on its quantity. A vector binding — a wind
component — has no place on the rail: wind is drawn over whatever layer is on
the map. So it opens its model with the wind overlay on, for this visit.

Core tells the run and valid time on screen, when there are any (core #958),
and both are written in UTC: the bundle opens that run and step where it
offers them, and its usual ones where it does not.

The query's names are in ``deep_link.json`` beside this module; the bundle's
``state/deepLink.ts`` is the other half, and a test there asserts it reads them.
"""

import json
from datetime import UTC
from pathlib import Path

from django.db.models import Q

from georiva.core.web_apps import AppLink

from .models import Quantity, QuantityBinding

#: The query names the bundle reads on load, shared with ``web/src/state/deepLink.ts``.
PARAMS: dict[str, str] = json.loads((Path(__file__).parent / "deep_link.json").read_text(encoding="utf-8"))


def links_for(request, variables, run=None, time=None):
    """``{variable_pk: [AppLink]}``: where the viewer shows each of ``variables`` to ``request``.

    ``run`` and ``time`` are the run and valid time on screen, or None.

    One query for the bindings, in the viewer's own order, and one for which of
    their models have a layer to draw; a Variable the viewer does not show is absent.
    """
    from .views import visible_bindings

    pks = {variable.pk for variable in variables}
    bindings = list(
        visible_bindings(request)
        .filter(Q(variable__in=pks) | Q(u_variable__in=pks) | Q(v_variable__in=pks))
        .order_by("source__order", "source__name", "quantity__order", "quantity__name")
    )
    drawing = _sources_with_a_layer(binding.source_id for binding in bindings)
    moment = {PARAMS[name]: _utc(value) for name, value in (("run", run), ("time", time)) if value is not None}

    links = {}
    for binding in bindings:
        link = _link(binding, drawing, moment)
        if link is None:
            continue
        for pk in (binding.variable_id, binding.u_variable_id, binding.v_variable_id):
            if pk in pks:
                links.setdefault(pk, []).append(link)
    return links


def _link(binding, drawing, moment):
    source = binding.source.slug
    quantity = binding.quantity

    if quantity.kind == Quantity.Kind.VECTOR:
        if binding.source_id not in drawing:
            # A model with nothing on the rail is not offered by the viewer:
            # the link would open somewhere else.
            return None
        return AppLink(str(quantity.name), {PARAMS["source"]: source, PARAMS["overlay"]: PARAMS["wind"], **moment})

    return AppLink(str(quantity.name), {PARAMS["source"]: source, PARAMS["quantity"]: quantity.slug, **moment})


def _utc(moment):
    """``moment`` as the address writes it: ``2026-03-01T06:00:00Z``."""
    return moment.astimezone(UTC).isoformat().replace("+00:00", "Z")


def _sources_with_a_layer(source_ids):
    """Which of ``source_ids`` bind a scalar quantity: the models the viewer's rail can draw."""
    return set(
        QuantityBinding.objects.filter(source_id__in=set(source_ids), quantity__kind=Quantity.Kind.SCALAR)
        .values_list("source_id", flat=True)
        .distinct()
    )
