use serde_json::{json, Value};

fn value(input: &Value, key: &str) -> Option<f64> {
    input[key].as_f64()
}
fn positive(input: &Value, key: &str) -> bool {
    value(input, key).is_some_and(|x| x.is_finite() && x > 0.0)
}
fn written(input: &Value, key: &str) -> bool {
    input[key].as_str().is_some_and(|s| !s.trim().is_empty())
}
fn reason(result: &mut Value, message: impl Into<String>) {
    result["reasons"]
        .as_array_mut()
        .unwrap()
        .push(json!(message.into()));
}
fn mode(input: &Value) -> &str {
    if input.get("supportDetailMode").is_none() {
        "whole"
    } else {
        input["supportDetailMode"].as_str().unwrap_or("")
    }
}
#[expect(
    clippy::too_many_arguments,
    reason = "Each local detail row carries explicit validity and documentation gates"
)]
fn compare(
    result: &mut Value,
    id: &str,
    label: &str,
    demand: f64,
    limit: Option<f64>,
    unit: &str,
    formula: &str,
    valid: bool,
    valid_reaction: bool,
    valid_tread: bool,
    documented: bool,
) {
    let ratio = demand / limit.unwrap_or(f64::NAN);
    let calculable = valid
        && valid_reaction
        && valid_tread
        && demand.is_finite()
        && demand >= 0.0
        && limit.is_some_and(|v| v.is_finite() && v > 0.0)
        && ratio.is_finite();
    if valid && valid_reaction && valid_tread && !calculable {
        reason(
            result,
            format!("Controleer het numerieke bereik van ‘{label}’."),
        );
    }
    let status = if calculable {
        if ratio > 1.0 {
            "fail"
        } else if documented {
            "pass"
        } else {
            "open"
        }
    } else {
        "open"
    };
    result["rows"]
        .as_array_mut()
        .unwrap()
        .push(json!({"id":id,"label":label,
        "demand":if calculable {Some(demand)} else {None},
        "limit":if calculable {limit} else {None},"unit":unit,
        "ratio":if calculable {Some(ratio)} else {None},"status":status,
        "caseLabel":"Maatgevende ontwerpoplegreactie per zijde","formula":formula}));
}

/// Local bearing and fastener checks for a documented two-edge tread support.
pub fn check_support_detail(input: &Value, reaction: &Value, tread: &Value) -> Value {
    let mut result = json!({"rows":[],"reasons":[]});
    let mode = mode(input);
    if mode == "whole" {
        return result;
    }
    let system = input["structureType"].as_str().unwrap_or("");
    let mechanical = matches!(system, "clt" | "grating");
    if !matches!(system, "glass" | "clt" | "grating")
        || !matches!(mode, "whole" | "bearing" | "fasteners" | "series")
    {
        reason(
            &mut result,
            "Kies een lokaal draagpad dat bij het tredemateriaal past.",
        );
        return result;
    }
    if system == "glass" && !matches!(mode, "whole" | "bearing") {
        reason(&mut result, "Voor een mechanische bevestiging aan glas is een projectspecifieke berekening van de bevestiging en het glas rond de aansluiting nodig.");
        return result;
    }
    let bearing = mode == "bearing" || (mode == "series" && mechanical);
    let fasteners = mechanical && matches!(mode, "fasteners" | "series");
    if bearing || fasteners {
        for (key, label) in [
            ("supportDetailSource", "Bron en detailnummer"),
            ("supportDetailRevision", "Revisie van het oplegdetail"),
            ("supportDetailGeometry", "Geometrie en toepasbaarheid"),
        ] {
            if !written(input, key) {
                reason(
                    &mut result,
                    format!("Leg vast hoe het detail is onderbouwd bij ‘{label}’."),
                );
            }
        }
    }
    if mode == "series" && mechanical && !written(input, "supportSeriesPath") {
        reason(
            &mut result,
            "Leg vast hoe het detail is onderbouwd bij ‘Krachtoverdracht in serie’.",
        );
    }
    let documented = result["reasons"].as_array().unwrap().is_empty();
    let reaction_kn = reaction.as_f64().unwrap_or(f64::NAN);
    let valid_reaction = reaction_kn.is_finite() && reaction_kn >= 0.0;
    let valid_tread = input["support"] == "two-edge"
        && tread["isWinder"] != true
        && positive(tread, "width")
        && positive(tread, "length");
    if !valid_reaction {
        reason(
            &mut result,
            "Een eindige maatgevende ontwerpoplegreactie per zijde is vereist.",
        );
    }
    if !valid_tread {
        reason(&mut result, "Een gevalideerde rechthoekige trede met breedte, diepte en twee evenwijdige opleglijnen is vereist.");
    }
    if bearing {
        let width = value(input, "bearingContactWidthMm").unwrap_or(f64::NAN);
        let length = value(input, "bearingContactLengthMm").unwrap_or(f64::NAN);
        let limit = value(input, "bearingPressureRd");
        let area = width * length;
        let all_positive = [width, length, area, limit.unwrap_or(f64::NAN)]
            .iter()
            .all(|v| v.is_finite() && *v > 0.0);
        let within = valid_tread
            && width <= value(tread, "width").unwrap() / 2.0
            && length <= value(tread, "length").unwrap();
        if !all_positive {
            reason(&mut result, "Vul een positieve effectieve contactbreedte, contactlengte en ontwerpgrens voor druk in.");
        }
        if valid_tread
            && width.is_finite()
            && width > 0.0
            && length.is_finite()
            && length > 0.0
            && !within
        {
            reason(&mut result, "De effectieve contactlengte moet binnen de tredediepte passen. De gemeenschappelijke contactbreedte per zijde mag geen overlap tussen beide oplegzones geven.");
        }
        compare(&mut result,"bearing-pressure","UGT · druk op de effectieve contactzone",
            reaction_kn / area * 1000.0,limit,"N/mm²",
            "pEd = 1000 · Rmax [kN] / (beff · leff [mm²]). De kleinste onderbouwde effectieve zone geldt voor de ongunstigste lastpositie aan beide zijden.",
            all_positive && within,valid_reaction,valid_tread,documented);
    }
    if fasteners {
        let count = value(input, "fastenerCount");
        let valid_count =
            count.is_some_and(|v| v.fract() == 0.0 && (1.0..=9_007_199_254_740_991.0).contains(&v));
        let factor = value(input, "fastenerMaxFactor").unwrap_or(f64::NAN);
        let single = value(input, "fastenerShearRd");
        let group = value(input, "fastenerGroupRd");
        let valid_distribution =
            valid_count && factor.is_finite() && factor > 0.0 && factor >= 1.0 / count.unwrap();
        if !valid_count {
            reason(
                &mut result,
                "Vul een positief geheel aantal meewerkende bevestigers per oplegzijde in.",
            );
        }
        if !factor.is_finite() || factor <= 0.0 || (valid_count && factor < 1.0 / count.unwrap()) {
            reason(&mut result, "De grootste afschuifkrachtfactor moet onderbouwd, positief en ten minste 1/n zijn.");
        }
        if !single.is_some_and(|v| v.is_finite() && v > 0.0) {
            reason(
                &mut result,
                "Vul de ontwerpweerstand in van de zwakste meewerkende bevestiger.",
            );
        }
        if !group.is_some_and(|v| v.is_finite() && v > 0.0) {
            reason(
                &mut result,
                "Vul de ontwerpweerstand van de hele bevestigingsgroep per zijde in.",
            );
        }
        compare(&mut result,"fastener-shear","UGT · zwaarst belaste afschuifbevestiger",
            reaction_kn*factor,single,"kN",
            "VEd,max = Rmax · projectfactor voor de grootste resultante per bevestiger. De krachtverdeling omvat de excentrische lastposities.",
            valid_distribution && single.is_some_and(|v| v.is_finite() && v>0.0),
            valid_reaction,valid_tread,documented);
        compare(&mut result,"fastener-group","UGT · bevestigingsgroep",reaction_kn,group,"kN",
            "VEd,groep = Rmax. De ontwerpgroepsweerstand geldt voor het gedocumenteerde patroon en de maatgevende excentriciteit.",
            valid_count && group.is_some_and(|v| v.is_finite() && v>0.0),
            valid_reaction,valid_tread,documented);
    }
    result
}
