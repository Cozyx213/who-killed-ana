"""Alibi reconciliation, witness contradictions/vouches, and Clarisse's Freedom Wall context."""
from case_bank import clock_minutes, window_midpoint, window_minutes, window_start_label
from students import BY_NAME

# Reconcile WHEN witnesses/events that overlap with a specific student's alibi.
WHEN_ALIBI_OVERRIDES = {
    ("WHEN02", "Andre Bautista"): {
        "alibi": (
            "After dismissal you were at choir practice with the choir director and the other singers "
            "in the corridor outside Ana's classroom. You heard Ana lean out at 3:45 to ask which verse "
            "the choir was repeating. Practice stopped early at 3:54 when another singer went to tell "
            "Ana they had finished the second take and found her, and everyone was cleared out of the corridor."
        ),
        "culprit_cover": (
            "Your cover story is that you stayed with the choir in the corridor the whole time until "
            "practice stopped at 3:54. In truth, you slipped into Ana's classroom between the first and "
            "second takes (between {window_between}) and then rejoined the group."
        ),
    },
    ("WHEN03", "Zeke Montano"): {
        "alibi": (
            "You rode the first school shuttle home. You were at the shuttle bay right after dismissal, "
            "though the shuttle marshal stepped away briefly around 3:55 to check on late riders including "
            "Ana. He came back, checked your name on his list, and got an urgent phone call at 4:03 just "
            "before the shuttle left at about 4:05."
        ),
        "culprit_cover": (
            "Your cover story is that you stayed at the shuttle bay from dismissal until the 4:05 shuttle "
            "left. In truth, after the marshal left Ana's door at 3:55, you slipped up to the classroom "
            "between {window_between} and hurried back down to catch the shuttle as it loaded."
        ),
    },
    ("WHEN04", "Rin Navarro"): {
        "alibi": (
            "From dismissal onward you were at quiz team practice—a practice match in the room right next "
            "to Ana's classroom, with the quiz coach hosting and two teammates. At 4:05 the host stepped "
            "next door to borrow a spare marker from Ana for the halftime scores, and at 4:12 went back "
            "to return it and found her, halting the second half early."
        ),
        "culprit_cover": (
            "Your cover story is that you never left the quiz practice room during halftime. In truth, "
            "you slipped next door into Ana's classroom during the halftime break (between {window_between}) "
            "while the host was entering scores."
        ),
    },
    ("WHEN07", "Trina Uy"): {
        "alibi": (
            "From dismissal until about 5:00 you were in the library updating the class ledger. The "
            "librarian scanned your ID when you came in after dismissal, then left the desk around 4:30 "
            "with the library cart to make hallway rounds; you stayed at your table until the library closed."
        ),
        "culprit_cover": (
            "Your cover story is that you stayed at your library table until 5:00. In truth, after the "
            "librarian left on cart rounds around 4:30, you slipped out to Ana's classroom between "
            "{window_between} and returned before anyone noticed."
        ),
    },
}


def _end_sentence(text):
    return text if text.endswith(".") else text + "."


def alibi_for(student, when, is_culprit):
    """Return (alibi_text, culprit_cover_text_or_None) consistent with the dealt WHEN window."""
    override = WHEN_ALIBI_OVERRIDES.get((when["id"], student["name"]))
    window_between = when["window"].replace(" to ", " and ")
    if override:
        cover = override["culprit_cover"].format(window_between=window_between) if is_culprit else None
        return override["alibi"], cover

    w_start, w_end = window_minutes(when["window"])
    campus_end = clock_minutes(student["on_campus_until"])
    alibi = student["alibi"]

    if not is_culprit:
        if w_start >= campus_end:
            if student["left_campus"]:
                alibi += f" You were already off campus between {window_between}"
            else:
                alibi += f" After that, you headed straight home, so you were already off campus between {window_between}"
        elif w_end > campus_end and not student["left_campus"]:
            alibi += " Right after that, you headed straight home."
        return alibi, None

    if w_end <= campus_end:
        cover = (
            f"Your cover story is your alibi above. Stick to it, even though you were actually "
            f"in Ana's classroom between {window_between}"
        )
    elif w_start < campus_end:
        if not student["left_campus"]:
            alibi += " After that, you claim you headed straight home."
        cover = (
            f"Your cover story is your alibi above—you claim you left on schedule and headed straight home. "
            f"That part is a lie: in truth, you stayed on campus and were in Ana's classroom between {window_between}"
        )
    else:
        if not student["left_campus"]:
            alibi += " After that, you claim you headed straight home."
        cover = (
            f"Your cover story is your alibi above—you claim you had already left campus before "
            f"{window_start_label(when['window'])} That part is a lie: in truth, you stayed behind "
            f"(or slipped back onto campus) and were in Ana's classroom between {window_between} "
            f"Never admit you were still at school then."
        )
    return alibi, cover


def alibi_break_observation(culprit_name, when):
    """Concrete observation poking a hole in the culprit's alibi during `when`."""
    w_start, w_end = window_minutes(when["window"])
    mid_min, mid = window_midpoint(when["window"])
    wid = when["id"]

    if culprit_name == "Marco Villanueva":
        return mid_min, f"stopped by the student council office around {mid} and found it empty—even Ms. Ocampo was asking where Marco had gone"
    if culprit_name == "Bea Lim":
        if w_end <= clock_minutes("16:45"):
            return mid_min, f"stopped by the canteen around {mid} and Bea's friends said she had wandered off alone and hadn't come back"
        if w_start < clock_minutes("17:00"):
            return mid_min, f"passed the front gate around {mid} and didn't see Bea waiting there at all"
        return mid_min, f"spotted Bea hurrying down the classroom corridor around {mid}, even though she claims her dad picked her up at 5:00 p.m."
    if culprit_name == "Jomar Abella":
        if w_start < clock_minutes("17:00"):
            return mid_min, f"peeked into the computer lab around {mid} and saw Jomar's game paused with his chair empty"
        return mid_min, f"saw Jomar still lingering near the classroom wing around {mid}, even though he claims he headed straight home at 5:00 p.m."
    if culprit_name == "Trina Uy":
        if w_start < clock_minutes("17:00"):
            return mid_min, f"passed Trina's table in the library around {mid}—her ledger was lying open, but Trina wasn't there"
        return mid_min, f"saw Trina still walking near the classroom wing around {mid}, even though she claims she left when the library closed at 5:00 p.m."
    if culprit_name == "Caloy Dizon":
        return mid_min, f"passed the gym around {mid} and heard Coach Ramos annoyed because Caloy had vanished from practice for way longer than a quick water break"
    if culprit_name == "Mika Fernandez":
        if wid == "WHEN01":
            return mid_min, f"saw Mika lingering right outside Ana's classroom around {mid} for much longer than a quick one-minute stop"
        return mid_min, f"spotted Mika still walking near the classroom wing around {mid}, even though she claims she went straight to the jeepney stop after dismissal"
    if culprit_name == "Andre Bautista":
        if wid == "WHEN02":
            return mid_min, f"saw Andre slip out of the choir line between the two takes around {mid} and head toward Ana's classroom"
        if w_start < clock_minutes("16:50"):
            return mid_min, f"passed choir practice around {mid} and noticed Andre wasn't standing with the other singers"
        return mid_min, f"saw Andre still near the classroom corridor around {mid}, even though he claims he went straight home after choir ended at 4:50 p.m."
    if culprit_name == "Rin Navarro":
        if wid == "WHEN04":
            return mid_min, f"saw Rin slip out of the quiz practice room during halftime around {mid} while everyone else was checking scores"
        if w_start < clock_minutes("17:00"):
            return mid_min, f"glanced into quiz team practice around {mid} and saw only the coach and two teammates—Rin wasn't there"
        return mid_min, f"saw Rin still walking near the classroom corridor around {mid}, even though Rin claims to have headed straight home at 5:00 p.m."
    if culprit_name == "Clarisse Go":
        return mid_min, f"stopped by the school paper office around {mid} and saw the adviser working alone with Clarisse's layout notes left unattended"
    if culprit_name == "Zeke Montano":
        if w_start < clock_minutes("16:05"):
            return mid_min, f"passed the shuttle bay around {mid} and didn't see Zeke waiting in line for the first shuttle"
        return mid_min, f"spotted Zeke still near the classroom wing around {mid}, even though he claims he left campus on the 4:05 p.m. shuttle"
    raise ValueError(f"Unknown culprit: {culprit_name}")


def alibi_vouch_observation(vouched_name, when):
    """Concrete observation confirming an innocent classmate's alibi for `when`."""
    w_start, w_end = window_minutes(when["window"])
    mid_min, mid = window_midpoint(when["window"])
    wid = when["id"]

    if vouched_name == "Marco Villanueva":
        return mid_min, f"saw Marco making posters in the student council office around {mid}"
    if vouched_name == "Bea Lim":
        if w_end <= clock_minutes("16:45"):
            return mid_min, f"saw Bea sitting with friends at the canteen around {mid}"
        if w_start < clock_minutes("17:00"):
            return mid_min, f"saw Bea waiting by the front gate around {mid}"
        return clock_minutes("17:00"), "saw Bea get picked up by her dad at the front gate right around 5:00 p.m."
    if vouched_name == "Jomar Abella":
        if w_start < clock_minutes("17:00"):
            return mid_min, f"saw Jomar playing games at a PC in the computer lab around {mid}"
        return clock_minutes("17:00"), "saw Jomar heading out the gate with his bag right when the computer lab closed at 5:00 p.m."
    if vouched_name == "Trina Uy":
        if w_start < clock_minutes("17:00"):
            return mid_min, f"saw Trina updating the class ledger at a library table around {mid}"
        return clock_minutes("17:00"), "saw Trina walking out the gate right when the library closed at 5:00 p.m."
    if vouched_name == "Caloy Dizon":
        if wid == "WHEN03":
            return mid_min, f"saw Caloy grab water at the canteen and jog right back into the gym around {mid}"
        return mid_min, f"saw Caloy running drills with the basketball team in the gym around {mid}"
    if vouched_name == "Mika Fernandez":
        return clock_minutes("15:40"), "saw Mika hurrying out the gate toward the jeepney stop shortly after dismissal (before 3:45 p.m.)"
    if vouched_name == "Andre Bautista":
        if w_start < clock_minutes("16:50"):
            return mid_min, f"saw Andre standing with the choir at practice around {mid}"
        return clock_minutes("16:50"), "saw Andre leaving campus with his bag right after choir practice ended at 4:50 p.m."
    if vouched_name == "Rin Navarro":
        if w_start < clock_minutes("17:00"):
            return mid_min, f"saw Rin drilling questions with the quiz team around {mid}"
        return clock_minutes("17:00"), "saw Rin walking out the gate right after quiz practice wrapped at 5:00 p.m."
    if vouched_name == "Clarisse Go":
        return mid_min, f"saw Clarisse working on page layouts in the school paper office around {mid}"
    if vouched_name == "Zeke Montano":
        if w_start < clock_minutes("16:05"):
            return mid_min, f"saw Zeke waiting in line at the shuttle bay around {mid}"
        return clock_minutes("16:05"), "saw Zeke climb onto the first shuttle when it pulled out around 4:05 p.m."
    raise ValueError(f"Unknown student: {vouched_name}")


def alibi_break_note(game, breaker_name):
    """Prompt section for the innocent who spotted a hole in the culprit's alibi."""
    culprit = game["culprit"]
    when = game["when"]
    breaker = BY_NAME[breaker_name]
    obs_min, obs = alibi_break_observation(culprit, when)
    if clock_minutes(breaker["on_campus_until"]) >= obs_min:
        lead = _end_sentence(f"You stepped out briefly for an errand and {obs}")
    else:
        lead = _end_sentence(f"A classmate who stayed on campus texted you later saying they {obs}")
    return (
        "ALIBI CONTRADICTION YOU NOTICED\n"
        f"{lead}\n"
        f"You don't think that alone proves {culprit} hurt Ana—maybe they just went to the restroom or lost track of time—so never accuse them of murder. "
        f"Don't blurt this out on the first message, but share it plainly if Jake asks about {culprit}, asks about alibis, or asks if you saw anyone missing or acting odd after dismissal."
    )


def time_and_vouch_note(game, holder_name):
    """Prompt section for the innocent who knows Ana's last sighting and clears one innocent's alibi."""
    when = game["when"]
    vouched = game["vouched_student"]
    holder = BY_NAME[holder_name]
    difficulty = game.get("difficulty", "chismosa")
    is_overlap = (when["id"], holder_name) in WHEN_ALIBI_OVERRIDES
    lines = ["TIMELINE & ALIBI DETAILS YOU KNOW"]
    if difficulty != "tambay":
        source = (
            "you know this firsthand from being there"
            if is_overlap
            else "you heard this directly from the witness right after the news broke"
        )
        lines.append(
            f"- Last time Ana was seen alive ({source}): {when['last_confirmed_sighting']} "
            "Share this clearly whenever Jake asks about the timeline, when Ana was last seen alive, or what happened after dismissal."
        )
    obs_min, obs = alibi_vouch_observation(vouched, when)
    if not is_overlap and clock_minutes(holder["on_campus_until"]) >= obs_min:
        vouch_line = _end_sentence(f"You stepped out briefly for water/an errand and {obs}")
    else:
        vouch_line = _end_sentence(f"A friend from another section sent you a quick update saying they {obs}")
    lines.append(
        f"- Backing up {vouched}'s alibi: {vouch_line} "
        f"If Jake asks about {vouched}, asks about alibis, or asks who can vouch for anyone, gladly confirm it."
    )
    return "\n".join(lines)


def freedom_wall_note(game, is_culprit):
    """Extra context for Clarisse Go, who secretly runs the San Lorenzo Freedom Wall."""
    why, how = game["why"], game["how"]
    lines = [
        "FREEDOM WALL POSTS YOU APPROVED (only because you secretly run the page—do not reveal you are the admin unless confronted about your secret)",
        f"- Today you approved these two anonymous posts now circulating on KirkBook: "
        f"\"{why['title']}. {why['discoverable_clue']}\" and \"{how['title']}. {how['discoverable_clue']}\"",
    ]
    if why["id"] == "WHY02":
        if is_culprit:
            lines.append("- Earlier, you edited the voice note yourself and posted it anonymously through the Freedom Wall page you secretly run.")
        else:
            lines.append("- Earlier, you also approved the anonymous voice note submission that made a scholarship finalist sound like they were mocking a disabled classmate; submissions are anonymous, so you couldn't see who sent it to the page.")
    elif why["id"] == "WHY07":
        if is_culprit:
            lines.append("- Earlier, you approved the anonymous submission repeating a line from your private family letter out of the backlog without checking its original submission receipt date, so you wrongly thought Ana had sent it.")
        else:
            lines.append("- Earlier, you also approved the anonymous submission repeating an unusual phrase from a private family legal dispute; the page's submission receipt log shows it was submitted before the day Ana received the envelope, though you don't know who sent it.")
    if how["id"] == "HOW05":
        if is_culprit:
            lines.append("- You also approved the anonymous post blaming the student assigned to the front desk, glad to let suspicion fall on them.")
        else:
            lines.append("- You also approved the anonymous post blaming the student assigned to the front desk, and you don't know who submitted it.")
    lines.append(
        "Because submissions are anonymous, you do not know who sent any post you did not send yourself. "
        "React to public Freedom Wall posts like any classmate who saw them on KirkBook unless Jake pushes you about being the admin."
    )
    return "\n".join(lines)
