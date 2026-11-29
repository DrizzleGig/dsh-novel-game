define e = Character(_("艾琳"), color="#c8ffc8")
define m = Character("麦穗")

label start:
    scene bg station
    show eileen happy
    e "别回头，往前走。"
    m "你确定？"
    "雾从站台尽头漫过来。"
    voice "audio/voice/ev0217.ogg"
    e "快走。"
    menu:
        "追上去":
            e "你选择追上去。"
            jump chase
        "留下":
            jump stay

label chase:
    e "你追了上去。"
    return

label stay:
    "你留在了原地。"
    return
