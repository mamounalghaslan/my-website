!function($) {
    "use strict";

    function initPreloader() {
        $("#status").fadeOut();
        $("#preloader").delay(350).fadeOut("slow");
        $("body").delay(350).css({ overflow: "visible" });
    }

    function initStickyNav() {
        var nav = document.querySelector("nav");
        window.onscroll = function() {
            nav.classList.toggle("stickyadd", window.pageYOffset > 200);
        };
        nav.querySelectorAll("ul li a").forEach(function(link) {
            link.addEventListener("click", function() {
                var toggler = document.querySelector(".navbar-toggler");
                if (toggler) toggler.click();
            });
        });
    }

    function initScrollspy() {
        new bootstrap.ScrollSpy(document.body, {
            target: "#main_nav",
            offset: 70
        });
    }

    initPreloader();
    initStickyNav();
    initScrollspy();
}(window.jQuery);
