# Configure-time embedding keeps webd and Bot self-contained. CMake watches every source asset.
function(dchat_embed_web_assets output)
    set(asset_root "${CMAKE_CURRENT_SOURCE_DIR}/web")
    set(asset_names
        home/index.html home/page.css home/page.js home/sky.js home/mark.svg home/star.js
        shared/markdown.js shared/markdown.css
        shared/tokens.css shared/base.css shared/components.css shared/theme.js shared/auth.js shared/icons.svg
        glimmer/index.html tides/index.html
        arena/index.html arena/style.css arena/game.js arena/models.js arena/surfaces.js arena/engine.js
        plaza/index.html plaza/page.js plaza/page.css
        chat/shared-app.html chat/shared-app.js chat/shared-app.css chat/app-links.js
        chat/miniapp-runner.html chat/miniapp.js chat/miniapp.css
        chat/center.html chat/center.js chat/room-bot.js chat/room-bot.css chat/chat-color.js chat/color-tools.js chat/color-tools.css
        chat/page.css chat/panel.css chat/avatar.js chat/media-status.js chat/drafts.js chat/send-state.js chat/reconnect.js chat/app.js chat/voice-transcript.js chat/message-search.js chat/markdown-editor.js chat/extra.js
        room-settings/page.css room-settings/page.js
        download/page.css download/page.js admin/page.css error/page.css
        bot/login/page.css bot/login/page.js
        bot/manage/page.css bot/manage/bootstrap.js bot/manage/page.js)
    set(asset_files)
    foreach(name IN LISTS asset_names)
        list(APPEND asset_files "${asset_root}/${name}")
    endforeach()
    set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS ${asset_files})
    get_filename_component(output_dir "${output}" DIRECTORY)
    file(MAKE_DIRECTORY "${output_dir}")
    file(WRITE "${output}" "#pragma once\n#include <string_view>\nnamespace dchat { namespace web {\nstruct Asset { std::string_view path, mime, body, etag; };\n")
    set(entries "")
    foreach(name IN LISTS asset_names)
        file(READ "${asset_root}/${name}" body)
        string(REGEX REPLACE "^shared/" "" public_name "${name}")
        string(FIND "${body}" ")DCHAT_WEB_ASSET\"" collision)
        if(NOT collision EQUAL -1)
            message(FATAL_ERROR "Web asset delimiter collision: ${name}")
        endif()
        string(SHA256 hash "${body}")
        string(SUBSTRING "${hash}" 0 16 short_hash)
        string(MAKE_C_IDENTIFIER "${name}" symbol)
        if(name MATCHES "\\.html$")
            # Page templates are only available through webd's HTML routes.
            file(APPEND "${output}" "inline constexpr char ${symbol}[] = R\"DCHAT_WEB_ASSET(${body})DCHAT_WEB_ASSET\";\n")
            continue()
        elseif(name MATCHES "\\.css$")
            set(mime "text/css; charset=utf-8")
        elseif(name MATCHES "\\.js$")
            set(mime "text/javascript; charset=utf-8")
        else()
            set(mime "image/svg+xml")
        endif()
        string(LENGTH "${body}" byte_count)
        file(APPEND "${output}" "inline constexpr std::string_view ${symbol}{R\"DCHAT_WEB_ASSET(${body})DCHAT_WEB_ASSET\", ${byte_count}};\n")
        string(APPEND entries "    {\"/assets/${public_name}\", \"${mime}\", ${symbol}, \"\\\"${short_hash}\\\"\"},\n")
    endforeach()
    file(APPEND "${output}" "inline const Asset* FindAsset(std::string_view path) {\n  static const Asset assets[] = {\n${entries}  };\n  for (const auto& asset : assets) if (asset.path == path) return &asset;\n  return nullptr;\n}\n} }\n")
endfunction()
