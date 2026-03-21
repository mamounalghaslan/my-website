!function($) {
    "use strict";

    var KerriApp = function() {};

    KerriApp.prototype.initPreLoader = function() {
        $('#status').fadeOut();
        $('#preloader').delay(350).fadeOut('slow');
        $('body').delay(350).css({ 'overflow': 'visible' });
    },

    KerriApp.prototype.initStickyMenu = function() {
        var navbar = document.querySelector('nav');
        window.onscroll = function() {
            if (window.pageYOffset > 200) {
                navbar.classList.add('stickyadd');
            } else {
                navbar.classList.remove('stickyadd');
            }
        };
        var navLinks = navbar.querySelectorAll("ul li a");
        [].forEach.call(navLinks, function(div) {
            div.addEventListener('click', function() {
                var toggler = document.querySelector(".navbar-toggler");
                if (toggler) toggler.click();
            });
        });
    },

    KerriApp.prototype.initScrollspy = function() {
        new bootstrap.ScrollSpy(document.body, {
            target: '#main_nav',
            offset: 70
        });
    },

    KerriApp.prototype.initColorSwitcher = function() {
        $('.pattern a').on('click', function(e) {
            e.preventDefault();
            $('.pattern a').removeClass('active');
            $(this).addClass('active');
            $('.data_color').attr('data-color', $(this).attr('data-color'));
        });
    },

    KerriApp.prototype.initBackToTop = function() {
        $(window).on('scroll', function() {
            if ($(this).scrollTop() > 100) {
                $('.back_top').fadeIn();
            } else {
                $('.back_top').fadeOut();
            }
        });
        $('.back_top').click(function() {
            $("html, body").animate({ scrollTop: 0 }, 1000);
            return false;
        });
    },

    KerriApp.prototype.init = function() {
        this.initPreLoader();
        this.initStickyMenu();
        this.initScrollspy();
        this.initColorSwitcher();
        this.initBackToTop();
    },

    $.KerriApp = new KerriApp, $.KerriApp.Constructor = KerriApp;
}(window.jQuery),

function($) {
    "use strict";
    $.KerriApp.init();
}(window.jQuery);

var dataTheme = document.getElementById('dataTheme');
dataTheme.addEventListener('click', function() {
    var body = document.body;
    if (body.getAttribute('data-bs-theme')) {
        body.removeAttribute('data-bs-theme');
    } else {
        body.setAttribute('data-bs-theme', 'dark');
    }
});