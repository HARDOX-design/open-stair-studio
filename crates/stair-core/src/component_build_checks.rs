use serde_json::{json, Value};

/// Domain-specific messages from the component editors. The persisted project
/// reader additionally normalizes text and checks all fields in one transaction.
pub fn build_checks(data: &Value, schema: &Value) -> Result<Value, String> {
    let kind = data["kind"].as_str().ok_or("Onbekend componenttype.")?;
    if let Some(measured) = data.get("measured") {
        return Ok(crate::component_fit_checks::fit_issues(
            kind,
            &data["raw"],
            measured,
        ));
    }
    let fields = schema["types"][kind]
        .as_array()
        .ok_or("Onbekend componenttype.")?;
    let p = &data["raw"];
    let n = |key: &str| p[key].as_f64().unwrap_or(f64::NAN);
    let mut issues = Vec::new();
    let mut error = |s: String| issues.push(json!({"level":"error","text":s}));
    for f in fields {
        let key = f["key"].as_str().unwrap();
        let label = f["label"].as_str().unwrap();
        let v = &p[key];
        if kind == "gangway" && f["type"] != "number" {
            continue;
        }
        if kind == "loft" && f["type"] != "number" {
            continue;
        }
        let integer = match kind {
            "spiral" => matches!(key, "risers" | "stepsPerTurn" | "spindlesPerTread"),
            "concrete" | "loft" | "gangway" => false,
            _ => f["step"].as_f64() == Some(1.0),
        };
        let ok = if f["type"] == "select" {
            f["options"]
                .as_array()
                .is_some_and(|opts| opts.iter().any(|o| o.get(0) == Some(v)))
        } else if f["type"] == "text" {
            v.as_str().is_some_and(|s| {
                s.encode_utf16().count() <= f["maxLength"].as_u64().unwrap_or(160) as usize
            })
        } else {
            v.as_f64().is_some_and(|v| {
                v >= f["min"].as_f64().unwrap_or(f64::NEG_INFINITY)
                    && v <= f["max"].as_f64().unwrap_or(f64::INFINITY)
                    && (!integer || v.fract() == 0.0)
            })
        };
        if !ok {
            let lower = label.to_lowercase();
            error(match kind {
                "loft" => format!(
                    "{label} moet tussen {} en {} {} liggen.",
                    f["min"],
                    f["max"],
                    f["unit"].as_str().unwrap_or("")
                ),
                "concrete" | "glass" | "cantilever" => format!("Controleer {lower}."),
                "gangway" => format!("Controleer {label}."),
                "steel" | "escape" => format!("Ongeldige invoer voor {label}."),
                "spiral" => format!("Ongeldige invoer voor {lower}."),
                _ => format!("Controleer de invoer voor {lower}."),
            });
        }
    }
    let h = n("height");
    let r = n("risers");
    let rise = h / r;
    let valid_h = h > 0.0 && h <= 10000.0;
    match kind {
        "loft" => {
            if n("rungsPerSegment").fract() != 0.0 {
                error("Geef een geheel aantal treden per segment op.".into());
            }
            for f in fields.iter().filter(|f| f["type"] == "select") {
                if !f["options"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .any(|o| o[0] == p[f["key"].as_str().unwrap()])
                {
                    error(format!(
                        "Controleer de keuze voor {}.",
                        f["label"].as_str().unwrap().to_lowercase()
                    ));
                }
            }
            if !h.is_finite() || h <= n("slabThickness") + 300.0 {
                error("Geef een verdiepingshoogte op die ruimte biedt onder het plafond.".into());
            }
        }
        "glass" | "cantilever" if !valid_h => {
            error("Geef een vloerverschil tussen 0 en 10.000 mm op.".into())
        }
        "steel" | "escape" if !valid_h => error("Controleer de verdiepingshoogte.".into()),
        "spiral" if !valid_h => {
            error("Geef een positief vloerverschil op van ten hoogste 10.000 mm.".into())
        }
        "concrete" => {
            if r.fract() != 0.0 || (p["layout"] == "return" && r < 6.0) {
                error("Gebruik hele optredes en minimaal drie optredes per retourvlucht.".into());
            }
            if !(h > 0.0 && h <= 14000.0) {
                error("Vul een positief vloerverschil tot 14.000 mm in.".into());
            }
            if n("landingThickness") <= n("nib") + n("pad") {
                error("De bordesdikte moet ruimte bieden aan de oplegnok, de oplegstrip en de ondersponning.".into());
            }
            if n("tongue") - n("joint") <= 2.0 * n("setback") {
                error("De nokprojectie minus stelvoeg en beide randafstanden moet een positieve oplegbreedte geven.".into());
            }
            let going = n("going");
            let waist = n("waist") * 1.0_f64.hypot(rise / going);
            if n("bevel") >= rise || n("bevel") + n("nosing") >= going {
                error("De neusafschuining moet binnen de optrede en aantrede blijven.".into());
            }
            if n("nib") >= waist + n("nosing") * rise / going {
                error("De oplegnok moet aan de voet boven de schuine onderzijde van de loopplaat passen.".into());
            }
            if n("nib") >= rise + waist - n("headShoulder") * rise / going {
                error("De kopschouder moet onder de bovennok voldoende doorsnede overhouden. Controleer nokhoogte, kopschouder en loopplaatdikte.".into());
            }
        }
        "gangway" => {
            let (lo, hi, now, off) = (n("waterLow"), n("waterHigh"), n("waterNow"), n("offset"));
            if lo > hi {
                error("De laagste waterstand ligt boven de hoogste.".into());
            }
            if now < lo || now > hi {
                error("Kies voor de 3D-weergave een waterstand binnen het bereik.".into());
            }
            if (off + lo).abs().max((off + hi).abs()) >= n("span").hypot(off) {
                error("De rol kan de ark niet bereiken binnen het opgegeven peilbereik.".into());
            }
            if 2.0 * n("sectionWall") >= n("sectionWidth").min(n("sectionDepth")) {
                error("De koker heeft geen vrije binnenmaat.".into());
            }
            if n("captureFactor") > 0.0 && n("captureFactor") < 1.0 {
                error("Gebruik voor aangrijpen een projectfactor van ten minste 1 of laat deze open (0).".into());
            }
            if n("trackMin") >= n("trackMax") {
                error("Het begin van de rolbaan moet vóór het einde liggen.".into());
            }
        }
        _ => (),
    }
    Ok(Value::Array(issues))
}
