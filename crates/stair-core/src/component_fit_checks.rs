use serde_json::{json, Value};

/// Verify a component against the section, clearance and bearing dimensions
/// actually used to build its solids. All lengths are in millimetres.
pub fn fit_issues(kind: &str, p: &Value, measured: &Value) -> Value {
    let n = |k: &str| p[k].as_f64().unwrap_or(f64::NAN);
    let m = |k: &str| measured[k].as_f64().unwrap_or(f64::NAN);
    let mut list = Vec::new();
    let mut check = |failed: bool, text: &str| {
        if failed {
            list.push(json!({"level":"error","text":text}));
        }
    };
    match kind {
        "loft" => {
            check(p["grip"]=="with" && m("railHalf")+31.0>=m("insideHalf")-23.0, "Ladder met handgreep raakt de zijruimte voor het openingsbeslag. Vergroot de sparing of verklein de ladderbreedte.");
            let beyond=m("packedMinX")<m("near") || m("packedMaxX")>m("far");
            check(beyond,"Het gevouwen ladderpakket steekt voorbij de binnenkant van de luikkast. Vergroot de sparingslengte.");
            check(!beyond && m("openingMaxX")>m("far"),"Tijdens het kantelen raakt het gevouwen pakket de kop van de luikkast. Vergroot de sparingslengte.");
            check(m("sweep")>n("freeRun"),&format!("Bij bediening ontbreekt {} mm vrije ruimte tot het obstakel.",(m("sweep")-n("freeRun")).ceil()));
            check(m("lowest") < -0.01,&format!("Luik of ladder zou tijdens bediening {} mm door de ondervloer bewegen. Pas inbouwhoogte of luiklengte aan.",(-m("lowest")).ceil()));
            check(m("aboveFloor")>n("freeAbove"),&format!("Boven de afgewerkte bovenvloer is {} mm vrije opberghoogte nodig.",m("aboveFloor").ceil()));
            if m("upperStep")>m("stepRise")*1.25 {list.push(json!({"level":"warning","text":"De overstap van de hoogste trede naar de bovenvloer is groter dan 1,25 maal de berekende tredeafstand. Stem het uitstapdetail af op de inbouwsituatie."}));}
            if m("pitch")<=100.0 {list.push(json!({"level":"error","text":"De treden liggen te dicht bij elkaar voor dit ladderdetail."}));}
        }

        "glass"=>{
            let floor=measured["floorPlate"]==true;
            let guard=p["guard"]!="none"; let frit=p["finish"]=="frit";
            check(floor && (m("endBearing")<=4.0 || ((guard || n("glassFloorOverlap")>0.0) && m("endBearing")<16.0)),
                "De eindplaat heeft vóór de vloerrand onvoldoende ruimte voor de oplegband of de gekozen hekvoet. Vergroot de eindplaatdiepte of verklein de overlap met de vloer.");
            check(floor && frit && n("glassEndDepth")<47.0,"De drie zeefdrukstroken passen niet op deze eindplaat. Kies helder glas of een grotere eindplaatdiepte.");
            check(m("supportDepth")<=4.0 || (guard && 0.45*m("supportDepth")<14.0) || (frit && m("depth")<47.0),
                "De plaatdiepte biedt te weinig ruimte voor de oplegband en de gekozen neusmarkering of balustrade.");
            check(m("depth")>=2.0*n("going"),"Bij deze zaagtandwang moet de glasplaat eindigen vóór de tweede volgende tredeneus.");
            check(m("rise")<=m("thickness")+40.0,"De optrede biedt onvoldoende hoogte voor glas, oplegschoen en onderstoel.");
        }
        "cantilever"=>{
            check(m("woodenSkin")<10.0 || 2.0*n("armWall")>=n("armWidth").min(n("armHeight")),"De koker vraagt een open kern en aan boven- en onderzijde minstens 10 mm hout in dit model.");
            check(m("rise")<=n("thickness")+15.0,"De optrede moet hoger zijn dan de houten huls met de vrije tussenruimte.");
        }
        "spiral"=>{
            check(m("walkR")<=m("hubR") || m("walkR")>=m("outerClear"),"De klimlijn moet tussen de buitenzijde van de spilhuls en de vrije binnenzijde van de leuning liggen.");
            check(m("rise")<=(m("footDepth")+m("thickness")+m("ribDrop")).max(n("foldDepth")+m("footDepth")),"De optrede biedt onvoldoende ruimte voor de trederand, voetplaat en consoles.");
        }
        "portable"=>check(m("rise")<=m("sole")+m("th"),"De onderste trede heeft onvoldoende ruimte boven de voeten. Verklein het aantal optredes of de trededikte."),
        "ladder"=>check(m("pitch")<=n("rungSize")+15.0 || m("firstTop")<=n("rungSize")+if measured["padded"]==true{15.0}else{0.0},"De gekozen sportafstand laat onvoldoende ruimte tussen opeenvolgende sporten en bij de voet."),
        "nouveau"=>check(m("rise")<=40.0,"De optrede moet groter zijn dan de tredeplaatdikte van 40 mm."),
        "steel"|"escape"=>{
            check(m("rise")<=m("deck")+50.0,"Optrede te klein voor de tredeconstructie, opleghoek en voetplaat.");
            if p["stringerStyle"]=="openFrame" {
                check(p["layout"]!="straight","Het open driehoekframe is voorlopig alleen voor een rechte vlucht beschikbaar.");
                let f=&measured["frame"]; let d=|k:&str|f[k].as_f64().unwrap_or(f64::NAN);
                check(!(d("run")>4.0*d("web") && d("right")-d("apex")>d("web") && f["hole"][1][1].as_f64().unwrap_or(f64::NAN)>d("base")+d("web")),"Het open driehoekgat past niet naast de volledige tredeopleghoeken en de voetregel.");
            }
        }
        _=>()
    }
    Value::Array(list)
}
